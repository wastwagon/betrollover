import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, QueryFailedError, Repository } from 'typeorm';
import { TipsterFollow } from './entities/tipster-follow.entity';
import { Tipster } from './entities/tipster.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { isAccaDeskPublishingPaused } from '../../config/acca-desk-tipsters.config';
import {
  isClassicAiHiddenFromBrowse,
  isClassicAiHiddenFromPublic,
} from '../../common/classic-ai-public-visibility.util';
import {
  canonicalizeTipsterUsername,
  tipsterSlugRedirectFromNew,
  tipsterSlugRedirectFromOld,
} from '../../config/tipster-slug-redirects';

function isUniqueViolation(err: unknown): boolean {
  if (!(err instanceof QueryFailedError)) return false;
  const code = (err as QueryFailedError & { driverError?: { code?: string } }).driverError?.code
    ?? (err as { code?: string }).code;
  return code === '23505';
}

@Injectable()
export class TipsterFollowService {
  constructor(
    @InjectRepository(TipsterFollow)
    private followRepo: Repository<TipsterFollow>,
    @InjectRepository(Tipster)
    private tipsterRepo: Repository<Tipster>,
    private notificationsService: NotificationsService,
  ) {}

  /** Same resolution as tipster profile (canonical / legacy slug). */
  private async findTipsterByUsernameOrAlias(username: string): Promise<Tipster | null> {
    const raw = (username || '').trim();
    if (!raw) return null;
    const fromOld = tipsterSlugRedirectFromOld(raw);
    const fromNew = tipsterSlugRedirectFromNew(raw);
    const candidates = [
      ...new Set(
        [
          canonicalizeTipsterUsername(raw),
          raw,
          fromOld?.newUsername,
          fromOld?.oldUsername,
          fromNew?.newUsername,
          fromNew?.oldUsername,
        ].filter(Boolean) as string[],
      ),
    ];
    for (const name of candidates) {
      const tipster = await this.tipsterRepo.findOne({ where: { username: name } });
      if (tipster) return tipster;
    }
    return null;
  }

  async follow(userId: number, username: string): Promise<{ success: boolean; is_following: true }> {
    const tipster = await this.findTipsterByUsernameOrAlias(username);
    if (!tipster) throw new NotFoundException('Tipster not found');
    if (isClassicAiHiddenFromPublic() && isClassicAiHiddenFromBrowse(tipster)) {
      throw new NotFoundException('Tipster not found');
    }
    if (isAccaDeskPublishingPaused(tipster.username)) {
      throw new NotFoundException('Tipster not found');
    }

    const existing = await this.followRepo.findOne({
      where: { userId, tipsterId: tipster.id },
    });
    // Idempotent: already following (or double-tap) is success, not 409.
    if (existing) return { success: true, is_following: true };

    try {
      await this.followRepo.save({ userId, tipsterId: tipster.id });
    } catch (err) {
      if (isUniqueViolation(err)) return { success: true, is_following: true };
      throw err;
    }

    if (tipster.userId && tipster.userId !== userId) {
      await this.notificationsService.create({
        userId: tipster.userId,
        type: 'new_follower',
        title: 'New Follower',
        message: 'Someone started following you on BetRollover.',
        link: `/tipsters/${tipster.username}`,
        icon: 'user-plus',
        sendEmail: true,
      }).catch(() => {});
    }

    return { success: true, is_following: true };
  }

  async unfollow(userId: number, username: string): Promise<{ success: boolean; is_following: false }> {
    const tipster = await this.findTipsterByUsernameOrAlias(username);
    if (!tipster) throw new NotFoundException('Tipster not found');

    await this.followRepo.delete({ userId, tipsterId: tipster.id });
    return { success: true, is_following: false };
  }

  async isFollowing(userId: number, tipsterId: number): Promise<boolean> {
    const uid = Number(userId);
    const tid = Number(tipsterId);
    if (!Number.isFinite(uid) || !Number.isFinite(tid)) return false;
    const count = await this.followRepo
      .createQueryBuilder('f')
      .where('f.user_id = :uid', { uid })
      .andWhere('f.tipster_id = :tid', { tid })
      .getCount();
    return count > 0;
  }

  async getFollowedTipsters(userId: number): Promise<{ id: number; username: string; displayName: string; avatarUrl: string | null }[]> {
    const follows = await this.followRepo.find({
      where: { userId },
      relations: ['tipster'],
      select: { tipster: { id: true, username: true, displayName: true, avatarUrl: true } },
    });
    return follows
      .filter((f) => f.tipster && !isAccaDeskPublishingPaused(f.tipster.username))
      .map((f) => ({
      id: f.tipster.id,
      username: f.tipster.username,
      displayName: f.tipster.displayName,
      avatarUrl: f.tipster.avatarUrl,
    }));
  }

  /**
   * Users who follow this tipster (newest first). Optional viewer id adds follow-back hints.
   */
  async getFollowersOfTipster(
    tipsterUsername: string,
    viewerUserId: number | undefined,
    limit: number,
    offset: number,
  ): Promise<{
    total: number;
    followers: Array<{
      user_id: number;
      display_name: string;
      username: string;
      avatar_url: string | null;
      tipster_username: string | null;
      tipster_id: number | null;
      you_follow_them: boolean;
      is_self: boolean;
      followed_at: string;
    }>;
  }> {
    const tipster = await this.tipsterRepo.findOne({ where: { username: tipsterUsername } });
    if (!tipster) throw new NotFoundException('Tipster not found');
    if (isAccaDeskPublishingPaused(tipster.username)) {
      throw new NotFoundException('Tipster not found');
    }

    const [rows, total] = await this.followRepo.findAndCount({
      where: { tipsterId: tipster.id },
      relations: ['user'],
      order: { followedAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    const followerUserIds = rows.map((r) => r.userId);
    let tipsterByUserId = new Map<number, { id: number; username: string }>();
    if (followerUserIds.length > 0) {
      const tipstersForUsers = await this.tipsterRepo.find({
        where: { userId: In(followerUserIds) },
        select: { id: true, userId: true, username: true },
      });
      tipsterByUserId = new Map(
        tipstersForUsers.filter((t) => t.userId != null).map((t) => [t.userId as number, { id: t.id, username: t.username }]),
      );
    }

    let followingTipsterIds = new Set<number>();
    if (viewerUserId && tipsterByUserId.size > 0) {
      const tipsterIds = [...tipsterByUserId.values()].map((x) => x.id);
      const vf = await this.followRepo.find({
        where: { userId: viewerUserId, tipsterId: In(tipsterIds) },
        select: { tipsterId: true },
      });
      followingTipsterIds = new Set(vf.map((f) => f.tipsterId));
    }

    return {
      total,
      followers: rows.map((r) => {
        const tinfo = tipsterByUserId.get(r.userId);
        const tipsterId = tinfo?.id ?? null;
        const tipsterUsernameOut = tinfo?.username ?? null;
        const youFollow = tipsterId != null && followingTipsterIds.has(tipsterId);
        return {
          user_id: r.userId,
          display_name: r.user.displayName,
          username: r.user.username,
          avatar_url: r.user.avatar,
          tipster_username: tipsterUsernameOut,
          tipster_id: tipsterId,
          you_follow_them: youFollow,
          is_self: viewerUserId != null && r.userId === viewerUserId,
          followed_at: r.followedAt.toISOString(),
        };
      }),
    };
  }
}
