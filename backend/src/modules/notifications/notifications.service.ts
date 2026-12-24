import { BadRequestException, Injectable, Logger, NotFoundException, Optional, Inject, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { UserNotificationPreference } from './entities/user-notification-preference.entity';
import {
  NOTIFICATION_PREFERENCE_GROUPS,
  NotificationPreferenceGroup,
  isNotificationPreferenceGroup,
  resolveNotificationPreferenceGroup,
} from './notification-preference-groups';
import { User } from '../users/entities/user.entity';
import { TipsterFollow } from '../predictions/entities/tipster-follow.entity';
import { Tipster } from '../predictions/entities/tipster.entity';
import { AccumulatorTicket } from '../accumulators/entities/accumulator-ticket.entity';
import { EmailService } from '../email/email.service';
import { PushService } from '../push/push.service';
import {
  ACCA_DESK_SHORTS_EMAIL_MAX,
  groupAccaDeskShortsByFollower,
  type AccaDeskShort,
} from '../email/acca-desk-shorts.config';

const PUSH_NOTIFICATION_TYPES = new Set([
  'subscription', 'subscription_refund', 'subscription_payout',
  'pick_published', 'new_pick_from_followed', 'settlement',
  'pick_comment', 'pick_comment_reply', 'pick_comment_thread', 'pick_comment_reaction',
  'pick_comment_mention', 'chat_mention', 'chat_dm', 'injury_alert',
]);

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private repo: Repository<Notification>,
    @InjectRepository(UserNotificationPreference)
    private prefRepo: Repository<UserNotificationPreference>,
    @InjectRepository(User)
    private userRepo: Repository<User>,
    @InjectRepository(TipsterFollow)
    private tipsterFollowRepo: Repository<TipsterFollow>,
    @InjectRepository(Tipster)
    private tipsterRepo: Repository<Tipster>,
    @InjectRepository(AccumulatorTicket)
    private ticketRepo: Repository<AccumulatorTicket>,
    @Inject(forwardRef(() => EmailService))
    private emailService: EmailService,
    @Optional() private pushService?: PushService,
  ) {}

  private async getTipsterFormSnapshot(tipsterUserId: number): Promise<{
    label: string;
    winRate: string;
    roi: string;
    streak: string;
    totalPicks: string;
    asOf: string;
  } | null> {
    const tipster = await this.tipsterRepo.findOne({
      where: { userId: tipsterUserId },
      select: ['id', 'currentStreak'],
    });
    if (!tipster) return null;
    // Align email form metrics with marketplace/profile stats: settled tickets basis.
    const row = await this.ticketRepo
      .createQueryBuilder('t')
      .select('COUNT(*)', 'total')
      .addSelect('SUM(CASE WHEN t.result = :won THEN 1 ELSE 0 END)', 'won')
      .addSelect('SUM(CASE WHEN t.result = :lost THEN 1 ELSE 0 END)', 'lost')
      .addSelect('COALESCE(SUM(CASE WHEN t.result = :won THEN t.totalOdds ELSE 0 END), 0)', 'totalOddsWon')
      .where('t.userId = :userId', { userId: tipsterUserId })
      .setParameter('won', 'won')
      .setParameter('lost', 'lost')
      .getRawOne<{ total: string; won: string; lost: string; totalOddsWon: string }>();
    const total = Number(row?.total ?? 0);
    const won = Number(row?.won ?? 0);
    const lost = Number(row?.lost ?? 0);
    const settled = won + lost;
    const totalOddsWon = Number(row?.totalOddsWon ?? 0);
    const winRate = (settled > 0 ? (won / settled) * 100 : 0).toFixed(1);
    const roi = (settled > 0 ? ((totalOddsWon - settled) / settled) * 100 : 0).toFixed(2);
    const streak = Number(tipster.currentStreak ?? 0);
    const totalPicks = String(total);
    const asOf = new Date().toISOString();
    const streakLabel = streak >= 0 ? `W${streak}` : `L${Math.abs(streak)}`;
    return {
      label: `Form: ${winRate}% Win Rate · ROI ${roi}% · Streak ${streakLabel} · ${totalPicks} picks`,
      winRate,
      roi,
      streak: streakLabel,
      totalPicks,
      asOf,
    };
  }

  async list(userId: number, limit = 20) {
    const items = await this.repo.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: limit,
      select: ['id', 'type', 'title', 'message', 'link', 'icon', 'metadata', 'isRead', 'createdAt'],
    });
    // Backward-compatible alias (`read`) while `isRead` remains canonical.
    return items.map((n) => ({ ...n, read: n.isRead }));
  }

  async markRead(userId: number, id: number) {
    const n = await this.repo.findOne({ where: { id, userId } });
    if (!n) throw new NotFoundException('Notification not found');
    n.isRead = true;
    n.readAt = new Date();
    await this.repo.save(n);
    return { ok: true };
  }

  private defaultGroupChannels(): {
    emailEnabled: boolean;
    inAppEnabled: boolean;
    pushEnabled: boolean;
  } {
    return { emailEnabled: true, inAppEnabled: true, pushEnabled: false };
  }

  private async loadGroupPreferences(userId: number): Promise<Map<NotificationPreferenceGroup, UserNotificationPreference>> {
    const rows = await this.prefRepo.find({ where: { userId } });
    const map = new Map<NotificationPreferenceGroup, UserNotificationPreference>();
    for (const row of rows) {
      if (isNotificationPreferenceGroup(row.notificationType)) {
        map.set(row.notificationType, row);
      }
    }
    return map;
  }

  private groupChannelsFromRow(
    group: NotificationPreferenceGroup,
    map: Map<NotificationPreferenceGroup, UserNotificationPreference>,
  ) {
    const row = map.get(group);
    const defaults = this.defaultGroupChannels();
    return {
      emailEnabled: row?.emailEnabled ?? defaults.emailEnabled,
      inAppEnabled: row?.inAppEnabled ?? defaults.inAppEnabled,
      pushEnabled: row?.pushEnabled ?? defaults.pushEnabled,
    };
  }

  async getPreferenceGroups(userId: number) {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: ['id', 'emailNotifications', 'pushNotifications'],
    });
    if (!user) throw new NotFoundException('User not found');
    const map = await this.loadGroupPreferences(userId);
    return {
      emailNotifications: user.emailNotifications,
      pushNotifications: user.pushNotifications,
      groups: NOTIFICATION_PREFERENCE_GROUPS.map((group) => ({
        group,
        ...this.groupChannelsFromRow(group, map),
      })),
    };
  }

  async updatePreferenceGroups(
    userId: number,
    body: {
      emailNotifications?: boolean;
      pushNotifications?: boolean;
      groups?: Array<{
        group: string;
        emailEnabled?: boolean;
        inAppEnabled?: boolean;
        pushEnabled?: boolean;
      }>;
    },
  ) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    if (body.emailNotifications !== undefined) {
      user.emailNotifications = body.emailNotifications === true;
    }
    if (body.pushNotifications !== undefined) {
      user.pushNotifications = body.pushNotifications === true;
    }
    await this.userRepo.save(user);

    if (body.groups?.length) {
      for (const g of body.groups) {
        if (!isNotificationPreferenceGroup(g.group)) {
          throw new BadRequestException(`Invalid notification group: ${g.group}`);
        }
        let row = await this.prefRepo.findOne({
          where: { userId, notificationType: g.group },
        });
        if (!row) {
          row = this.prefRepo.create({
            userId,
            notificationType: g.group,
            ...this.defaultGroupChannels(),
          });
        }
        if (g.emailEnabled !== undefined) row.emailEnabled = g.emailEnabled === true;
        if (g.inAppEnabled !== undefined) row.inAppEnabled = g.inAppEnabled === true;
        if (g.pushEnabled !== undefined) row.pushEnabled = g.pushEnabled === true;
        await this.prefRepo.save(row);
      }
    }

    return this.getPreferenceGroups(userId);
  }

  private async resolveDeliveryChannels(
    userId: number,
    type: string,
  ): Promise<{ inApp: boolean; email: boolean; push: boolean }> {
    const group = resolveNotificationPreferenceGroup(type);
    const map = await this.loadGroupPreferences(userId);
    const channels = this.groupChannelsFromRow(group, map);
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: ['pushNotifications'],
    });
    return {
      inApp: channels.inAppEnabled,
      email: channels.emailEnabled,
      push: channels.pushEnabled && user?.pushNotifications === true,
    };
  }

  async create(data: {
    userId: number;
    type: string;
    title: string;
    message: string;
    link?: string;
    icon?: string;
    sendEmail?: boolean;
    /** If true, send email whenever user has an email address (bypasses emailNotifications). Use for follower new-pick alerts. */
    alwaysSendEmail?: boolean;
    metadata?: Record<string, string>;
  }): Promise<Notification | null> {
    const channels = await this.resolveDeliveryChannels(data.userId, data.type);
    let allowEmail = false;
    if (data.sendEmail && channels.email) {
      const user = await this.userRepo.findOne({
        where: { id: data.userId },
        select: ['email', 'emailNotifications'],
      });
      allowEmail = Boolean(
        user?.email && (user.emailNotifications || data.alwaysSendEmail === true),
      );
    }

    if (!channels.inApp && !allowEmail && !channels.push) {
      return null;
    }

    let n: Notification | null = null;
    if (channels.inApp) {
      n = this.repo.create({
        userId: data.userId,
        type: data.type,
        title: data.title,
        message: data.message,
        link: data.link ?? null,
        icon: data.icon ?? 'bell',
        metadata: data.metadata ?? null,
      });
      await this.repo.save(n);
    }

    if (channels.push && this.pushService && PUSH_NOTIFICATION_TYPES.has(data.type)) {
      this.pushService
        .sendToUser(data.userId, {
          title: data.title,
          body: data.message,
          link: data.link ?? undefined,
          icon: data.icon,
        })
        .catch(() => {});
    }

    if (allowEmail) {
      const user = await this.userRepo.findOne({
        where: { id: data.userId },
        select: ['email'],
      });
      if (user?.email) {
        this.emailService
          .sendNotificationEmail(user.email, {
            type: data.type,
            title: data.title,
            message: data.message,
            link: data.link ?? undefined,
            metadata: {
              ...data.metadata,
              ...(data.alwaysSendEmail ? { followerAlert: '1' } : {}),
            },
          })
          .then((r) => {
            if (r && 'sent' in r && !r.sent) {
              this.logger.warn(
                `Notification email not sent for user ${data.userId} (${data.type}): ${(r as { error?: string }).error || 'unknown'}`,
              );
            }
          })
          .catch((err) => this.logger.warn(`Notification email failed for user ${data.userId}: ${err}`));
      }
    }
    return n;
  }

  /**
   * In-app + email + push for every user following this tipster (except the creator).
   * Used for human marketplace picks and AI prediction → marketplace sync.
   */
  async notifyFollowersOfNewCoupon(params: {
    tipsterId: number;
    tipsterUserId: number;
    tipsterDisplayName: string;
    couponTitle: string;
    price: number;
    accumulatorId: number;
    couponCard?: {
      totalOdds: number;
      legs: Array<{
        matchDescription: string;
        prediction: string;
        odds: number;
        matchDate?: string | null;
      }>;
      isSubscription?: boolean;
    };
    /** Acca Desk batches follower email after the daily publish run. */
    skipEmail?: boolean;
  }): Promise<void> {
    // Resolve followers by tipster profile owner (user id). Matches how follows are stored (tipster_id → tipsters.id)
    // and avoids silent misses if tipsterId ever diverged from the creator's profile row.
    const followRows = await this.tipsterFollowRepo
      .createQueryBuilder('f')
      .innerJoin('f.tipster', 't')
      .where('t.userId = :uid', { uid: params.tipsterUserId })
      .select('f.userId', 'userId')
      .getRawMany<{ userId: number }>();
    const followerIds = followRows
      .map((r) => Number(r.userId))
      .filter((id) => Number.isFinite(id) && id !== params.tipsterUserId);
    if (followerIds.length === 0) return;

    const tipsterName = params.tipsterDisplayName || 'A tipster';
    const tipsterForm = await this.getTipsterFormSnapshot(params.tipsterUserId);
    const price = Number(params.price) || 0;
    const link = `/coupons/${params.accumulatorId}`;
    const message = `${tipsterName} posted a new pick${price > 0 ? ` at GHS ${price.toFixed(2)}` : ' (free)'}.`;

    const baseMetadata = {
      tipsterName,
      pickId: String(params.accumulatorId),
      pickTitle: params.couponTitle || '',
      ...(tipsterForm
        ? {
            tipsterForm: tipsterForm.label,
            tipsterWinRate: tipsterForm.winRate,
            tipsterRoi: tipsterForm.roi,
            tipsterStreak: tipsterForm.streak,
            tipsterTotalPicks: tipsterForm.totalPicks,
            tipsterFormAsOf: tipsterForm.asOf,
          }
        : {}),
      audience: 'followers',
      deliveryMode: params.couponCard ? 'detailed_card' : 'teaser',
    } as Record<string, string>;

    for (const followerId of followerIds) {
      await this.create({
        userId: followerId,
        type: 'new_pick_from_followed',
        title: 'New Pick from Tipster You Follow',
        message,
        link,
        icon: 'bell',
        sendEmail: !params.skipEmail && !params.couponCard,
        alwaysSendEmail: !params.skipEmail && !params.couponCard,
        metadata: baseMetadata,
      }).catch((err) => this.logger.warn(`notifyFollowersOfNewCoupon: user ${followerId} ${err}`));

      if (params.couponCard && !params.skipEmail) {
        const user = await this.userRepo.findOne({
          where: { id: followerId },
          select: ['email'],
        });
        if (!user?.email) continue;
        try {
          await this.emailService.sendCouponCardEmail(user.email, {
            tipsterName,
            accumulatorId: params.accumulatorId,
            couponTitle: params.couponTitle,
            tipsterForm: tipsterForm?.label,
            tipsterFormAsOf: tipsterForm?.asOf,
            totalOdds: params.couponCard.totalOdds,
            price,
            link,
            legs: params.couponCard.legs,
            isSubscription: params.couponCard.isSubscription ?? false,
          });
        } catch (err) {
          this.logger.warn(
            `notifyFollowersOfNewCoupon rich email failed for user ${followerId}, sending teaser fallback: ${err}`,
          );
          try {
            await this.emailService.sendNotificationEmail(user.email, {
              type: 'new_pick_from_followed',
              title: 'New Pick from Tipster You Follow',
              message,
              link,
              metadata: { ...baseMetadata, followerAlert: '1' },
            });
          } catch (fallbackErr) {
            this.logger.warn(`notifyFollowersOfNewCoupon teaser fallback failed for user ${followerId}: ${fallbackErr}`);
          }
        }
      }
    }
  }

  /**
   * One email per follower after Acca Desk's daily publish, listing 2-folds from bots they follow.
   * In-app alerts still fire per coupon; this replaces the per-coupon email flood.
   */
  async notifyFollowersOfAccaDeskShorts(shorts: AccaDeskShort[]): Promise<{ sent: number; skipped: number }> {
    const published = shorts.filter((s) => Number.isFinite(s.ticketId) && s.ticketId > 0);
    if (!published.length) return { sent: 0, skipped: 0 };

    const tipsterUserIds = [...new Set(published.map((s) => s.tipsterUserId).filter((id) => id > 0))];
    if (!tipsterUserIds.length) return { sent: 0, skipped: 0 };

    const followRows = await this.tipsterFollowRepo
      .createQueryBuilder('f')
      .innerJoin('f.tipster', 't')
      .where('t.userId IN (:...uids)', { uids: tipsterUserIds })
      .select('f.userId', 'userId')
      .addSelect('t.userId', 'tipsterUserId')
      .getRawMany<{ userId: number | string; tipsterUserId: number | string }>();

    const grouped = groupAccaDeskShortsByFollower(
      published,
      followRows.map((r) => ({
        userId: Number((r as { userId?: unknown; user_id?: unknown }).userId ?? (r as { user_id?: unknown }).user_id),
        tipsterUserId: Number(
          (r as { tipsterUserId?: unknown; tipster_user_id?: unknown }).tipsterUserId ??
            (r as { tipster_user_id?: unknown }).tipster_user_id,
        ),
      })),
    );

    let sent = 0;
    let skipped = 0;
    for (const [followerId, list] of grouped) {
      const channels = await this.resolveDeliveryChannels(followerId, 'new_pick_from_followed');
      const user = await this.userRepo.findOne({
        where: { id: followerId },
        select: ['email', 'emailNotifications'],
      });
      if (!channels.email || !user?.email || !user.emailNotifications) {
        skipped++;
        continue;
      }
      const slice = list.slice(0, ACCA_DESK_SHORTS_EMAIL_MAX).map((s) => ({
        ticketId: s.ticketId,
        title: s.title,
        tipsterName: s.tipsterDisplayName,
        totalOdds: s.totalOdds,
        legs: s.legs,
      }));
      const result = await this.emailService.sendAccaDeskShortsEmail(user.email, slice);
      if (result.sent) sent++;
      else skipped++;
    }

    this.logger.log(`Acca Desk shorts email: sent=${sent} skipped=${skipped} followers=${grouped.size}`);
    return { sent, skipped };
  }

  /**
   * Notify explicit users (e.g., paid subscribers) about a subscribers-only pick.
   * Does not use follower graph.
   */
  async notifyUsersOfSubscriptionCoupon(params: {
    recipientUserIds: number[];
    tipsterUserId: number;
    tipsterDisplayName: string;
    couponTitle: string;
    accumulatorId: number;
    couponCard: {
      totalOdds: number;
      legs: Array<{
        matchDescription: string;
        prediction: string;
        odds: number;
        matchDate?: string | null;
      }>;
    };
  }): Promise<void> {
    const recipients = [...new Set((params.recipientUserIds || []).filter((id) => id !== params.tipsterUserId))];
    if (recipients.length === 0) return;
    const tipsterName = params.tipsterDisplayName || 'A tipster';
    const tipsterForm = await this.getTipsterFormSnapshot(params.tipsterUserId);
    const link = `/coupons/${params.accumulatorId}`;
    const message = `${tipsterName} posted a new subscribers-only pick.`;

    for (const userId of recipients) {
      await this.create({
        userId,
        type: 'subscription',
        title: 'New Subscribers-Only Pick',
        message,
        link,
        icon: 'star',
        sendEmail: false,
        metadata: {
          tipsterName,
          pickId: String(params.accumulatorId),
          pickTitle: params.couponTitle || '',
          ...(tipsterForm
            ? {
                tipsterForm: tipsterForm.label,
                tipsterWinRate: tipsterForm.winRate,
                tipsterRoi: tipsterForm.roi,
                tipsterStreak: tipsterForm.streak,
                tipsterTotalPicks: tipsterForm.totalPicks,
                tipsterFormAsOf: tipsterForm.asOf,
              }
            : {}),
          audience: 'subscribers',
          deliveryMode: 'detailed_card',
        },
      }).catch((err) => this.logger.warn(`notifyUsersOfSubscriptionCoupon: user ${userId} ${err}`));

      try {
        const user = await this.userRepo.findOne({
          where: { id: userId },
          select: ['email', 'emailNotifications'],
        });
        if (user?.email && user.emailNotifications) {
          await this.emailService.sendCouponCardEmail(user.email, {
            tipsterName,
            accumulatorId: params.accumulatorId,
            couponTitle: params.couponTitle,
            tipsterForm: tipsterForm?.label,
            tipsterFormAsOf: tipsterForm?.asOf,
            totalOdds: params.couponCard.totalOdds,
            price: 0,
            link,
            legs: params.couponCard.legs,
            isSubscription: true,
          });
        }
      } catch (err) {
        this.logger.warn(`notifyUsersOfSubscriptionCoupon email failed for user ${userId}: ${err}`);
      }
    }
  }
}
