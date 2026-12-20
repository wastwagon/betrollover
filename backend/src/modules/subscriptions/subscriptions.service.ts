import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { AccumulatorTicket } from '../accumulators/entities/accumulator-ticket.entity';
import { TipsterSubscriptionPackage } from './entities/tipster-subscription-package.entity';
import { Subscription } from './entities/subscription.entity';
import { SubscriptionEscrow } from './entities/subscription-escrow.entity';
import { SubscriptionCouponAccess } from './entities/subscription-coupon-access.entity';
import { RoiGuaranteeRefund } from './entities/roi-guarantee-refund.entity';
import { WalletService } from '../wallet/wallet.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Tipster } from '../predictions/entities/tipster.entity';
import { User, UserStatus } from '../users/entities/user.entity';
import { TipsterService } from '../tipster/tipster.service';
import { TipstersApiService } from '../predictions/tipsters-api.service';
import { ApiSettings } from '../admin/entities/api-settings.entity';
import { clampPlatformCommissionPercent } from '../../common/platform-commission';
import {
  CLASSIC_AI_TIPSTER_TYPE,
  classicAiPublicExcludeSql,
  isClassicAiHiddenFromPublic,
} from '../../common/classic-ai-public-visibility.util';
import { VIP_TIPSTER_TYPE } from '../../config/vip-tipster.config';
import { isVipRosterUsername, VIP_PACKAGE_OWNER_USERNAME } from '../../config/vip-roster.config';
import { isHumanVipPackagesEnabled } from '../../common/subscriptions-enabled';
import { isFreeVipEnabled } from '../../common/free-vip';
import { TelegramVipService } from '../telegram/telegram-vip.service';
import {
  HUMAN_VIP_INCLUDED_SLIPS_PER_PERIOD,
  vipPackageDeliveryMeta,
} from './vip-package-channel';

export interface CreatePackageDto {
  name: string;
  price: number;
  durationDays?: number;
}

export interface UpdatePackageDto {
  name?: string;
  price?: number;
  durationDays?: number;
  status?: 'active' | 'inactive';
}


@Injectable()
export class SubscriptionsService {
  constructor(
    @InjectRepository(TipsterSubscriptionPackage)
    private readonly packageRepo: Repository<TipsterSubscriptionPackage>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepo: Repository<Subscription>,
    @InjectRepository(SubscriptionEscrow)
    private readonly escrowRepo: Repository<SubscriptionEscrow>,
    @InjectRepository(SubscriptionCouponAccess)
    private readonly couponAccessRepo: Repository<SubscriptionCouponAccess>,
    @InjectRepository(Tipster)
    private readonly tipsterRepo: Repository<Tipster>,
    @InjectRepository(User)
    private readonly usersRepo: Repository<User>,
    private readonly tipsterService: TipsterService,
    @Inject(forwardRef(() => TipstersApiService))
    private readonly tipstersApi: TipstersApiService,
    private readonly walletService: WalletService,
    private readonly notificationsService: NotificationsService,
    @InjectRepository(ApiSettings)
    private readonly apiSettingsRepo: Repository<ApiSettings>,
    private readonly telegramVip: TelegramVipService,
  ) {}

  async countSubscriptionCouponsInWindow(packageId: number, windowDays: number): Promise<number> {
    const days = Math.min(Math.max(windowDays, 1), 366);
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - days);
    return this.couponAccessRepo
      .createQueryBuilder('sca')
      .innerJoin(AccumulatorTicket, 'at', 'at.id = sca.accumulatorId')
      .where('sca.subscriptionPackageId = :packageId', { packageId })
      .andWhere('at.createdAt >= :since', { since })
      .getCount();
  }

  /** Ensures tipster owns packages and has not exceeded rolling coupon cap per package. */
  async assertCanLinkCouponsToPackages(tipsterUserId: number, packageIds: number[]) {
    if (!packageIds?.length) return;
    if (
      !isHumanVipPackagesEnabled() &&
      !(await this.telegramVip.isHouseVipUserId(tipsterUserId))
    ) {
      throw new ForbiddenException(
        'Independent VIP packages are paused. Publish to the marketplace instead.',
      );
    }
    const tipster = await this.tipsterRepo.findOne({
      where: { userId: tipsterUserId },
      select: ['tipsterType', 'username'],
    });
    const isVipDesk = (tipster?.tipsterType || '').toLowerCase() === VIP_TIPSTER_TYPE;
    const onVipRoster = isVipRosterUsername(tipster?.username);
    for (const pkgId of packageIds) {
      const pkg = await this.getPackage(pkgId);
      if (pkg.tipsterUserId !== tipsterUserId) {
        throw new ForbiddenException('You can only link picks to your own subscription packages');
      }
      if (pkg.status !== 'active') {
        throw new BadRequestException(`Subscription package "${pkg.name}" is not active`);
      }
      // Desk publishers post more than the human 2-slip cap. A createdAt window would block the next slot.
      if (isVipDesk || onVipRoster) continue;
      const n = await this.countSubscriptionCouponsInWindow(pkgId, pkg.durationDays);
      if (n >= HUMAN_VIP_INCLUDED_SLIPS_PER_PERIOD) {
        throw new BadRequestException(
          `This VIP plan includes ${HUMAN_VIP_INCLUDED_SLIPS_PER_PERIOD} subscription picks per ${pkg.durationDays}-day period for "${pkg.name}". Try again when older picks fall outside the window.`,
        );
      }
    }
  }

  async createPackage(tipsterUserId: number, dto: CreatePackageDto) {
    if (
      !isHumanVipPackagesEnabled() &&
      !(await this.telegramVip.isHouseVipUserId(tipsterUserId))
    ) {
      throw new ForbiddenException(
        'Independent VIP packages are paused. Sell paid picks on the marketplace instead.',
      );
    }
    const user = await this.usersRepo.findOne({ where: { id: tipsterUserId }, select: ['id'] });
    if (!user) throw new NotFoundException('User not found');
    const ticketMap = await this.tipstersApi.getPublicTicketStatsForUsers([tipsterUserId]);
    const ts = ticketMap.get(tipsterUserId);
    const roi = ts?.roi ?? 0;
    const winRate = ts?.winRate ?? 0;
    let minimumROI = 20.0;
    let minimumWinRate = 30.0;
    try {
      const row = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
      minimumROI = Number(row?.minimumROI ?? 20.0);
      minimumWinRate = Number(row?.minimumWinRate ?? 30.0);
    } catch {
      /* use defaults */
    }
    const roiOk = roi >= minimumROI;
    const wrOk = winRate >= minimumWinRate;
    if (!roiOk || !wrOk) {
      const parts: string[] = [];
      if (!roiOk) {
        parts.push(`ROI ${roi.toFixed(2)}% (minimum ${minimumROI}%)`);
      }
      if (!wrOk) {
        parts.push(`win rate ${winRate.toFixed(1)}% (minimum ${minimumWinRate}%)`);
      }
      throw new BadRequestException(
        `VIP packages require the same performance minimums as paid marketplace picks. Current: ${parts.join('; ')}. Improve with free picks until both metrics qualify.`,
      );
    }

    const existingActive = await this.packageRepo.count({
      where: { tipsterUserId, status: 'active' },
    });
    if (existingActive > 0) {
      throw new BadRequestException(
        'You already have an active VIP package. Archive or deactivate it before creating another.',
      );
    }
    const normalizedPrice = Number(dto.price);
    if (!Number.isFinite(normalizedPrice) || normalizedPrice <= 0) {
      throw new BadRequestException('VIP package price must be greater than 0');
    }
    const pkg = this.packageRepo.create({
      tipsterUserId,
      name: dto.name,
      price: normalizedPrice,
      durationDays: dto.durationDays ?? 30,
      roiGuaranteeEnabled: false,
      roiGuaranteeMin: null,
      status: 'active',
    });
    const saved = await this.packageRepo.save(pkg);
    const tipster = await this.tipsterRepo.findOne({
      where: { userId: tipsterUserId },
      select: ['tipsterType'],
    });
    return this.serializePackage(saved, tipster?.tipsterType);
  }

  private serializePackage(pkg: TipsterSubscriptionPackage, tipsterType?: string | null) {
    return {
      id: pkg.id,
      name: pkg.name,
      price: Number(pkg.price),
      durationDays: pkg.durationDays,
      status: pkg.status,
      tipsterUserId: pkg.tipsterUserId,
      roiGuaranteeMin: pkg.roiGuaranteeMin != null ? Number(pkg.roiGuaranteeMin) : null,
      roiGuaranteeEnabled: !!pkg.roiGuaranteeEnabled,
      createdAt: pkg.createdAt,
      updatedAt: pkg.updatedAt,
      ...vipPackageDeliveryMeta(tipsterType),
    };
  }

  async getPackagesByTipsterUsername(username: string) {
    const tipster = await this.tipsterRepo.findOne({ where: { username } });
    if (!tipster?.userId) return [];
    return this.getPackagesByTipster(tipster.userId);
  }

  async getPackagesByTipster(tipsterUserId: number) {
    const tipster = await this.tipsterRepo.findOne({
      where: { userId: tipsterUserId },
      select: ['tipsterType', 'username', 'isAi'],
    });
    const roster = isVipRosterUsername(tipster?.username);
    if (isFreeVipEnabled() && (roster || tipster?.isAi)) return [];
    if (
      !isHumanVipPackagesEnabled() &&
      !roster &&
      !(await this.telegramVip.isHouseVipUserId(tipsterUserId))
    ) {
      return [];
    }
    let packageUserId = tipsterUserId;
    if (roster) {
      const owner = await this.tipsterRepo.findOne({
        where: { username: VIP_PACKAGE_OWNER_USERNAME },
        select: ['userId'],
      });
      if (owner?.userId) packageUserId = owner.userId;
    }
    const pkgs = await this.packageRepo.find({
      where: { tipsterUserId: packageUserId, status: 'active' },
      order: { createdAt: 'DESC' },
    });
    const channelType = roster ? VIP_TIPSTER_TYPE : tipster?.tipsterType;
    return pkgs.map((pkg) => this.serializePackage(pkg, channelType));
  }

  /**
   * Public list: active VIP packages whose tipster user account is active (same rule as /tipsters).
   * Suspended or inactive users are excluded so packages do not appear on the subscription marketplace.
   */
  async getMarketplacePackages(options?: { limit?: number; offset?: number }) {
    const limit = Math.min(Math.max(options?.limit ?? 24, 1), 100);
    const offset = Math.max(options?.offset ?? 0, 0);
    const baseQb = this.packageRepo
      .createQueryBuilder('p')
      .innerJoin(User, 'u', 'u.id = p.tipsterUserId')
      .innerJoin(Tipster, 't', 't.userId = p.tipsterUserId')
      .where('p.status = :pkgStatus', { pkgStatus: 'active' })
      .andWhere('u.status = :userStatus', { userStatus: UserStatus.ACTIVE });
    if (!isHumanVipPackagesEnabled()) {
      baseQb.andWhere('(t.tipsterType = :vipDesk OR LOWER(t.username) = :vipOwner)', {
        vipDesk: VIP_TIPSTER_TYPE,
        vipOwner: VIP_PACKAGE_OWNER_USERNAME.toLowerCase(),
      });
    }
    if (isClassicAiHiddenFromPublic()) {
      baseQb.andWhere(classicAiPublicExcludeSql('t'), { classicAiTipsterType: CLASSIC_AI_TIPSTER_TYPE });
    }
    if (isFreeVipEnabled()) {
      baseQb.andWhere('t.isAi = false');
    }

    const total = await baseQb.clone().getCount();
    const pkgs = await baseQb
      .clone()
      .orderBy('p.createdAt', 'DESC')
      .skip(offset)
      .take(limit)
      .getMany();
    if (pkgs.length === 0) {
      return { items: [], total: 0, hasMore: false };
    }
    const tipsterUserIds = [...new Set(pkgs.map((p) => p.tipsterUserId))];
    const tipsters = await this.tipsterRepo.find({
      where: { userId: In(tipsterUserIds) },
      select: ['id', 'userId', 'username', 'displayName', 'avatarUrl', 'bio', 'isAi', 'tipsterType'],
    });
    const userIdToTipster = new Map<number, Tipster>();
    for (const t of tipsters) {
      if (t.userId != null) userIdToTipster.set(t.userId, t);
    }
    const ticketStatsMap = await this.tipstersApi.getPublicTicketStatsForUsers(tipsterUserIds);
    const earningsEntries = await Promise.all(
      tipsterUserIds.map(async (uid) => [uid, await this.tipsterService.getTotalPayoutEarnings(uid)] as const),
    );
    const earningsByUserId = new Map<number, number>(earningsEntries);
    const items = pkgs.map((pkg) => {
      const t = userIdToTipster.get(pkg.tipsterUserId);
      const ts = ticketStatsMap.get(pkg.tipsterUserId);
      const earnings = earningsByUserId.get(pkg.tipsterUserId) ?? 0;
      const performance = ts
        ? {
            roi: ts.roi,
            winRate: ts.winRate,
            totalPicks: ts.total,
            wonPicks: ts.won,
            lostPicks: ts.lost,
            totalEarnings: earnings,
          }
        : {
            roi: 0,
            winRate: 0,
            totalPicks: 0,
            wonPicks: 0,
            lostPicks: 0,
            totalEarnings: earnings,
          };
      return {
        package: {
          id: pkg.id,
          name: pkg.name,
          price: Number(pkg.price),
          durationDays: pkg.durationDays,
          tipsterUserId: pkg.tipsterUserId,
          roiGuaranteeMin: pkg.roiGuaranteeMin != null ? Number(pkg.roiGuaranteeMin) : null,
          roiGuaranteeEnabled: pkg.roiGuaranteeEnabled,
          ...vipPackageDeliveryMeta(isVipRosterUsername(t?.username) ? VIP_TIPSTER_TYPE : t?.tipsterType),
        },
        tipster: t
          ? {
              id: t.id,
              username: t.username,
              displayName: t.displayName,
              avatarUrl: t.avatarUrl,
              bio: t.bio,
              isAi: !!t.isAi,
              tipsterType: t.tipsterType ?? null,
              profileRoi: ts != null ? Number(ts.roi) : null,
              profileWinRate: ts != null ? Number(ts.winRate) : null,
              totalPredictions: ts?.total ?? 0,
              currentStreak: ts?.currentStreak ?? 0,
              bestStreak: ts?.bestStreak ?? 0,
            }
          : null,
        performance,
      };
    });
    return { items, total, hasMore: offset + items.length < total };
  }

  async getPackage(id: number) {
    const pkg = await this.packageRepo.findOne({ where: { id } });
    if (!pkg) throw new NotFoundException('Subscription package not found');
    return pkg;
  }

  async getAdminAiPackages() {
    const aiTipsters = await this.tipsterRepo.find({
      where: { isAi: true },
      select: ['id', 'userId', 'username', 'displayName', 'avatarUrl', 'isActive'],
      order: { id: 'ASC' },
    });
    const userIds = aiTipsters.map((t) => t.userId).filter((id): id is number => typeof id === 'number');
    const pkgs = userIds.length
      ? await this.packageRepo.find({
          where: { tipsterUserId: In(userIds) },
          order: { createdAt: 'DESC' },
        })
      : [];
    const packageByUserId = new Map<number, TipsterSubscriptionPackage>();
    for (const p of pkgs) {
      if (!packageByUserId.has(p.tipsterUserId)) packageByUserId.set(p.tipsterUserId, p);
    }
    return aiTipsters.map((t) => ({
      tipster: {
        id: t.id,
        userId: t.userId,
        username: t.username,
        displayName: t.displayName,
        avatarUrl: t.avatarUrl,
        isActive: t.isActive,
      },
      package: t.userId ? packageByUserId.get(t.userId) ?? null : null,
    }));
  }

  /** Unpublish a VIP package (human or AI). Does not cancel existing subscriber periods. */
  async adminDeactivateSubscriptionPackage(packageId: number): Promise<{ ok: boolean; message: string }> {
    await this.updatePackageByAdmin(packageId, { status: 'inactive' });
    return {
      ok: true,
      message:
        'Package removed from the VIP marketplace. Existing subscribers keep access until their period ends. You can turn it back on from the tipster dashboard or Admin → AI tipster packages.',
    };
  }

  async updatePackageByAdmin(packageId: number, dto: UpdatePackageDto) {
    const pkg = await this.getPackage(packageId);
    if (dto.name !== undefined) pkg.name = dto.name.trim();
    if (dto.price !== undefined) {
      const normalizedPrice = Number(dto.price);
      if (!Number.isFinite(normalizedPrice) || normalizedPrice <= 0) {
        throw new BadRequestException('VIP package price must be greater than 0');
      }
      pkg.price = normalizedPrice;
    }
    if (dto.durationDays !== undefined) pkg.durationDays = dto.durationDays;
    if (dto.status !== undefined) pkg.status = dto.status;
    pkg.roiGuaranteeEnabled = false;
    pkg.roiGuaranteeMin = null;
    return this.packageRepo.save(pkg);
  }

  async setAllAiPackageStatuses(status: 'active' | 'inactive') {
    const aiTipsters = await this.tipsterRepo.find({
      where: { isAi: true },
      select: ['userId'],
    });
    const userIds = aiTipsters
      .map((t) => t.userId)
      .filter((id): id is number => typeof id === 'number');
    if (userIds.length === 0) {
      return { updated: 0 };
    }
    const result = await this.packageRepo
      .createQueryBuilder()
      .update(TipsterSubscriptionPackage)
      .set({ status })
      .where('tipster_user_id IN (:...userIds)', { userIds })
      .execute();
    return { updated: result.affected ?? 0 };
  }

  async getPublicPackage(id: number) {
    const pkg = await this.getPackage(id);
    if (
      !isHumanVipPackagesEnabled() &&
      !(await this.telegramVip.isHouseVipUserId(pkg.tipsterUserId))
    ) {
      throw new NotFoundException('Package not found');
    }
    const tipster = await this.tipsterRepo.findOne({
      where: { userId: pkg.tipsterUserId },
      select: ['tipsterType'],
    });
    return this.serializePackage(pkg, tipster?.tipsterType);
  }

  async subscribe(userId: number, packageId: number) {
    const pkg = await this.getPackage(packageId);
    if (pkg.status !== 'active') {
      throw new BadRequestException('This subscription package is not available');
    }
    if (
      !isHumanVipPackagesEnabled() &&
      !(await this.telegramVip.isHouseVipUserId(pkg.tipsterUserId))
    ) {
      throw new BadRequestException('This subscription package is not available');
    }
    if (isFreeVipEnabled()) {
      const seller = await this.tipsterRepo.findOne({
        where: { userId: pkg.tipsterUserId },
        select: ['isAi', 'username', 'tipsterType'],
      });
      if (seller?.isAi || isVipRosterUsername(seller?.username) || seller?.tipsterType === VIP_TIPSTER_TYPE) {
        throw new BadRequestException('These tips are free during Free VIP. No subscription needed.');
      }
    }
    if (pkg.tipsterUserId === userId) {
      throw new BadRequestException('You cannot subscribe to your own package');
    }

    if (await this.hasActiveSubscriptionToTipster(userId, pkg.tipsterUserId)) {
      throw new BadRequestException('You already have an active subscription to this tipster.');
    }

    const amount = Number(pkg.price);
    if (amount <= 0) throw new BadRequestException('Invalid package price');

    const now = new Date();
    const endsAt = new Date(now);
    endsAt.setDate(endsAt.getDate() + pkg.durationDays);

    await this.walletService.debit(
      userId,
      amount,
      'subscription',
      `sub-${packageId}-${Date.now()}`,
      `Subscription: ${pkg.name}`,
    );

    const sub = this.subscriptionRepo.create({
      userId,
      packageId,
      startedAt: now,
      endsAt,
      amountPaid: amount,
      status: 'active',
    });
    const saved = await this.subscriptionRepo.save(sub);

    const apiRow = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    const rateAtPurchase = clampPlatformCommissionPercent(apiRow?.platformCommissionRate);

    const escrow = this.escrowRepo.create({
      subscriptionId: saved.id,
      amount,
      status: 'held',
      commissionRatePercentAtPurchase: rateAtPurchase,
    });
    await this.escrowRepo.save(escrow);

    this.notificationsService
      .create({
        userId,
        type: 'subscription',
        title: 'Subscription Active',
        message: `You're now subscribed to ${pkg.name}. Included VIP slips appear in My Subscriptions. Paid marketplace picks from this tipster are still sold separately.`,
        link: '/subscriptions',
        icon: 'star',
        sendEmail: true,
        metadata: { packageName: pkg.name },
      })
      .catch(() => {});

    saved.package = pkg;
    this.telegramVip.grantAccessForSubscription(userId, saved).catch(() => {});

    return {
      subscription: saved,
      package: pkg,
      endsAt,
    };
  }

  async getMySubscriptionCoupons(userId: number) {
    const now = new Date();
    const subs = await this.subscriptionRepo.find({
      where: { userId, status: 'active' },
      relations: ['package'],
    });
    if (subs.length === 0) return [];

    const activeSubs = subs.filter((s) => !s.endsAt || new Date(s.endsAt) > now);
    if (activeSubs.length === 0) return [];

    const packageIds = activeSubs.map((s) => s.packageId);
    if (packageIds.length === 0) return [];

    const accessRows = await this.couponAccessRepo.find({
      where: { subscriptionPackageId: In(packageIds) },
    });
    return [...new Set(accessRows.map((a) => a.accumulatorId))];
  }

  async getMySubscriptions(userId: number) {
    const rows = await this.subscriptionRepo.find({
      where: { userId },
      relations: ['package'],
      order: { createdAt: 'DESC' },
    });
    const telegramVip = await this.telegramVip.accessForUser(userId);
    const houseId = await this.telegramVip.houseVipTipsterUserId();
    const tipsterUserIds = [
      ...new Set(rows.map((s) => s.package?.tipsterUserId).filter((id): id is number => Number.isFinite(id))),
    ];
    const tipsters = tipsterUserIds.length
      ? await this.tipsterRepo.find({
          where: { userId: In(tipsterUserIds) },
          select: ['userId', 'tipsterType', 'username'],
        })
      : [];
    const typeByUser = new Map(tipsters.map((t) => [t.userId as number, t.tipsterType]));
    const usernameByUser = new Map(tipsters.map((t) => [t.userId as number, t.username]));
    return rows.map((s) => ({
      ...s,
      package: s.package
        ? {
            ...this.serializePackage(s.package, typeByUser.get(s.package.tipsterUserId)),
            tipsterUsername: usernameByUser.get(s.package.tipsterUserId) ?? null,
          }
        : s.package,
      telegramVip: houseId && s.package?.tipsterUserId === houseId ? telegramVip : null,
    }));
  }

  async refreshTelegramVipAccess(userId: number) {
    if (!(await this.telegramVip.hasActiveHouseVip(userId))) {
      throw new ForbiddenException('Active VIP subscription required.');
    }
    return this.telegramVip.refreshAccess(userId);
  }

  /** Active subscriber user IDs for one or more packages (excludes expired/cancelled). */
  async getActiveSubscriberUserIdsForPackages(packageIds: number[]): Promise<number[]> {
    if (!packageIds?.length) return [];
    const now = new Date();
    const rows = await this.subscriptionRepo.find({
      where: {
        packageId: In(packageIds),
        status: 'active',
      },
      select: ['userId', 'endsAt'],
    });
    const activeIds = rows
      .filter((s) => !s.endsAt || new Date(s.endsAt) > now)
      .map((s) => s.userId);
    return [...new Set(activeIds)];
  }

  /** True when user has an active (not expired) subscription to any package owned by this tipster user. */
  async hasActiveSubscriptionToTipster(userId: number, tipsterUserId: number): Promise<boolean> {
    const now = new Date();
    const count = await this.subscriptionRepo
      .createQueryBuilder('s')
      .innerJoin('s.package', 'pkg')
      .where('s.userId = :userId', { userId })
      .andWhere('s.status = :status', { status: 'active' })
      .andWhere('pkg.tipsterUserId = :tipsterUserId', { tipsterUserId })
      .andWhere('(s.endsAt IS NULL OR s.endsAt > :now)', { now })
      .getCount();
    return count > 0;
  }

  /** True when the user has any active (not expired / not cancelled) VIP subscription. */
  async hasAnyActiveSubscription(userId: number): Promise<boolean> {
    const now = new Date();
    const count = await this.subscriptionRepo
      .createQueryBuilder('s')
      .where('s.userId = :userId', { userId })
      .andWhere('s.status = :status', { status: 'active' })
      .andWhere('(s.endsAt IS NULL OR s.endsAt > :now)', { now })
      .getCount();
    return count > 0;
  }

  /** VIP plan unlocks only coupons linked to the subscribed package — not paid marketplace listings. */
  async hasSubscriptionAccessToCoupon(userId: number, accumulatorId: number): Promise<boolean> {
    const now = new Date();
    const count = await this.couponAccessRepo
      .createQueryBuilder('sca')
      .innerJoin(
        Subscription,
        's',
        's.packageId = sca.subscriptionPackageId',
      )
      .where('sca.accumulatorId = :accumulatorId', { accumulatorId })
      .andWhere('s.userId = :userId', { userId })
      .andWhere('s.status = :status', { status: 'active' })
      .andWhere('(s.endsAt IS NULL OR s.endsAt > :now)', { now })
      .getCount();
    return count > 0;
  }

  async isCouponLinkedToSubscriptionPackage(accumulatorId: number): Promise<boolean> {
    const n = await this.couponAccessRepo.count({ where: { accumulatorId } });
    return n > 0;
  }

  async countPackageCouponsPostedBetween(packageId: number, from: Date, to: Date): Promise<number> {
    return this.couponAccessRepo
      .createQueryBuilder('sca')
      .innerJoin(AccumulatorTicket, 'at', 'at.id = sca.accumulatorId')
      .where('sca.subscriptionPackageId = :packageId', { packageId })
      .andWhere('at.createdAt >= :from', { from })
      .andWhere('at.createdAt <= :to', { to })
      .getCount();
  }

  /** Add coupon to subscription packages (called when tipster creates coupon with subscription placement) */
  async addCouponToPackages(accumulatorId: number, packageIds: number[], tipsterUserId: number) {
    if (!packageIds?.length) return;
    await this.assertCanLinkCouponsToPackages(tipsterUserId, packageIds);
    for (const pkgId of packageIds) {
      await this.couponAccessRepo
        .createQueryBuilder()
        .insert()
        .values({ subscriptionPackageId: pkgId, accumulatorId })
        .orIgnore()
        .execute();
    }
  }

  async cancelAtPeriodEnd(userId: number, subscriptionId: number) {
    const sub = await this.subscriptionRepo.findOne({
      where: { id: subscriptionId, userId },
    });
    if (!sub) throw new NotFoundException('Subscription not found');
    if (sub.status !== 'active') {
      throw new BadRequestException('Subscription is not active');
    }
    // Plans are prepaid and do not auto-renew. Access and escrow stay until endsAt;
    // nightly settlement then pays the tipster (30% platform / 70% tipster).
    return {
      ok: true,
      message: 'VIP plans do not auto-renew. Access stays until the listed end date; no further charge.',
      endsAt: sub.endsAt,
    };
  }

  /** Tipsters who have at least one subscription package (for admin filters). */
  async listAdminSubscriptionTipsters(): Promise<
    Array<{ tipsterUserId: number; username: string; displayName: string; isAi: boolean }>
  > {
    const pkgs = await this.packageRepo.find({ select: ['tipsterUserId'] });
    const userIds = [...new Set(pkgs.map((p) => p.tipsterUserId).filter((id) => Number.isFinite(id)))];
    if (userIds.length === 0) return [];
    const tipsters = await this.tipsterRepo.find({
      where: { userId: In(userIds) },
      select: ['userId', 'username', 'displayName', 'isAi'],
      order: { displayName: 'ASC' },
    });
    return tipsters
      .filter((t) => t.userId != null)
      .map((t) => ({
        tipsterUserId: t.userId as number,
        username: t.username,
        displayName: t.displayName,
        isAi: !!t.isAi,
      }));
  }

  async listAdminSubscriptions(filters: {
    status?: string;
    tipsterUserId?: number;
    /** When set, returns all matching rows for this subscriber (not subject to global cap). */
    subscriberUserId?: number;
    tipsterKind?: 'human' | 'ai' | 'all';
    createdFrom?: string;
    createdTo?: string;
  }): Promise<
    Array<{
      id: number;
      status: string;
      startedAt: Date;
      endsAt: Date;
      amountPaid: number;
      createdAt: Date;
      escrowStatus: string | null;
      escrowGrossAmount: number | null;
      escrowCommissionRateAtPurchase: number | null;
      escrowReleasedTipsterNet: number | null;
      escrowReleasedPlatformFee: number | null;
      escrowReleasedCommissionRate: number | null;
      subscriber: { id: number; username: string; displayName: string };
      package: {
        id: number;
        name: string;
        price: number;
        durationDays: number;
        roiGuaranteeMin: number | null;
        roiGuaranteeEnabled: boolean;
        tipsterUserId: number;
      };
      tipster: {
        username: string;
        displayName: string;
        avatarUrl: string | null;
        isAi: boolean;
      } | null;
      /** Same settled-pick stats as VIP marketplace (per tipster). */
      performance: {
        roi: number;
        winRate: number;
        totalPicks: number;
        wonPicks: number;
        lostPicks: number;
        totalEarnings: number;
      } | null;
    }>
  > {
    const qb = this.subscriptionRepo
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.user', 'subscriber')
      .leftJoinAndSelect('s.package', 'pkg')
      .orderBy('s.createdAt', 'DESC');
    if (filters.subscriberUserId != null && Number.isFinite(filters.subscriberUserId)) {
      qb.andWhere('s.userId = :subUid', { subUid: filters.subscriberUserId });
    } else {
      qb.take(5000);
    }
    if (filters.status && filters.status !== 'all') {
      qb.andWhere('s.status = :st', { st: filters.status });
    }
    if (filters.tipsterUserId != null && Number.isFinite(filters.tipsterUserId)) {
      qb.andWhere('pkg.tipsterUserId = :tid', { tid: filters.tipsterUserId });
    }
    if (filters.createdFrom) {
      const from = new Date(filters.createdFrom);
      if (!Number.isNaN(from.getTime())) {
        qb.andWhere('s.createdAt >= :from', { from });
      }
    }
    if (filters.createdTo) {
      const to = new Date(filters.createdTo);
      if (!Number.isNaN(to.getTime())) {
        to.setHours(23, 59, 59, 999);
        qb.andWhere('s.createdAt <= :to', { to });
      }
    }
    const rows = await qb.getMany();
    const tipsterUserIds = [...new Set(rows.map((r) => r.package?.tipsterUserId).filter((id): id is number => typeof id === 'number'))];
    const tipsters =
      tipsterUserIds.length > 0
        ? await this.tipsterRepo.find({
            where: { userId: In(tipsterUserIds) },
            select: ['userId', 'username', 'displayName', 'avatarUrl', 'isAi'],
          })
        : [];
    const tipMap = new Map(tipsters.filter((t) => t.userId != null).map((t) => [t.userId as number, t]));
    const ticketStatsMap = await this.tipstersApi.getPublicTicketStatsForUsers(tipsterUserIds);
    const earningsEntries = await Promise.all(
      tipsterUserIds.map(async (uid) => [uid, await this.tipsterService.getTotalPayoutEarnings(uid)] as const),
    );
    const earningsByUserId = new Map<number, number>(earningsEntries);
    const subIds = rows.map((r) => r.id);
    const escrows =
      subIds.length > 0
        ? await this.escrowRepo.find({ where: { subscriptionId: In(subIds) } })
        : [];
    const escMap = new Map(escrows.map((e) => [e.subscriptionId, e]));
    const mapped = rows.map((s) => {
      const pkg = s.package;
      const tipsterUserId = pkg.tipsterUserId;
      const t = tipMap.get(tipsterUserId);
      const esc = escMap.get(s.id);
      const ts = ticketStatsMap.get(tipsterUserId);
      const earnings = earningsByUserId.get(tipsterUserId) ?? 0;
      const performance = ts
        ? {
            roi: ts.roi,
            winRate: ts.winRate,
            totalPicks: ts.total,
            wonPicks: ts.won,
            lostPicks: ts.lost,
            totalEarnings: earnings,
          }
        : {
            roi: 0,
            winRate: 0,
            totalPicks: 0,
            wonPicks: 0,
            lostPicks: 0,
            totalEarnings: earnings,
          };
      return {
        id: s.id,
        status: s.status,
        startedAt: s.startedAt,
        endsAt: s.endsAt,
        amountPaid: Number(s.amountPaid),
        createdAt: s.createdAt,
        escrowStatus: esc?.status ?? null,
        escrowGrossAmount: esc?.amount != null ? Number(esc.amount) : null,
        escrowCommissionRateAtPurchase:
          esc?.commissionRatePercentAtPurchase != null
            ? Number(esc.commissionRatePercentAtPurchase)
            : null,
        escrowReleasedTipsterNet: esc?.releasedTipsterNet != null ? Number(esc.releasedTipsterNet) : null,
        escrowReleasedPlatformFee:
          esc?.releasedPlatformFee != null ? Number(esc.releasedPlatformFee) : null,
        escrowReleasedCommissionRate:
          esc?.releasedCommissionRatePercent != null
            ? Number(esc.releasedCommissionRatePercent)
            : null,
        subscriber: {
          id: s.user.id,
          username: s.user.username,
          displayName: s.user.displayName,
        },
        package: {
          id: pkg.id,
          name: pkg.name,
          price: Number(pkg.price),
          durationDays: pkg.durationDays,
          roiGuaranteeMin: pkg.roiGuaranteeMin != null ? Number(pkg.roiGuaranteeMin) : null,
          roiGuaranteeEnabled: !!pkg.roiGuaranteeEnabled,
          tipsterUserId,
        },
        tipster: t
          ? {
              username: t.username,
              displayName: t.displayName,
              avatarUrl: t.avatarUrl ?? null,
              isAi: !!t.isAi,
            }
          : null,
        performance,
      };
    });
    const kind = filters.tipsterKind ?? 'all';
    if (kind === 'human') {
      return mapped.filter((r) => r.tipster && !r.tipster.isAi);
    }
    if (kind === 'ai') {
      return mapped.filter((r) => r.tipster?.isAi === true);
    }
    return mapped;
  }

  /**
   * Remove a subscriber row. If escrow is still held, refunds the subscriber first.
   * If escrow was already released to the tipster, no wallet movement (payout already happened).
   */
  async adminDeleteSubscription(subscriptionId: number): Promise<{
    ok: boolean;
    refundedAmount: number | null;
    message: string;
  }> {
    const sub = await this.subscriptionRepo.findOne({
      where: { id: subscriptionId },
      relations: ['package'],
    });
    if (!sub) throw new NotFoundException('Subscription not found');
    const userId = sub.userId;
    const pkgName = sub.package?.name ?? 'VIP package';
    const escrow = await this.escrowRepo.findOne({ where: { subscriptionId } });
    let refundDue = 0;
    if (escrow?.status === 'held') {
      refundDue = Number(escrow.amount);
    }

    await this.subscriptionRepo.manager.transaction(async (em) => {
      await em.delete(RoiGuaranteeRefund, { subscriptionId });
      await em.delete(SubscriptionEscrow, { subscriptionId });
      const del = await em.delete(Subscription, { id: subscriptionId });
      if (!del.affected) {
        throw new NotFoundException('Subscription not found');
      }
    });

    if (refundDue > 0) {
      await this.walletService.credit(
        userId,
        refundDue,
        'refund',
        `admin-sub-del-${subscriptionId}`,
        `Admin removed subscription: ${pkgName}`,
      );
    }

    return {
      ok: true,
      refundedAmount: refundDue > 0 ? refundDue : null,
      message:
        refundDue > 0
          ? `Subscription removed. GHS ${refundDue.toFixed(2)} refunded to the subscriber (pending settlement).`
          : escrow?.status === 'released'
            ? 'Subscription removed. The tipster had already been paid after period end; no refund issued.'
            : 'Subscription removed.',
    };
  }

  /**
   * Remove every subscription row for a user (same rules as adminDeleteSubscription per row).
   * Use when revoking access without hunting rows hidden by global admin list limits.
   */
  async adminRevokeAllSubscriptionsForSubscriber(subscriberUserId: number): Promise<{
    ok: boolean;
    removed: number;
    totalRefunded: number;
    details: Array<{ subscriptionId: number; refundedAmount: number | null }>;
  }> {
    const exists = await this.usersRepo.findOne({ where: { id: subscriberUserId }, select: ['id'] });
    if (!exists) throw new NotFoundException('User not found');

    const rows = await this.subscriptionRepo.find({
      where: { userId: subscriberUserId },
      select: ['id'],
      order: { id: 'ASC' },
    });
    const details: Array<{ subscriptionId: number; refundedAmount: number | null }> = [];
    let totalRefunded = 0;
    for (const r of rows) {
      const res = await this.adminDeleteSubscription(r.id);
      details.push({
        subscriptionId: r.id,
        refundedAmount: res.refundedAmount,
      });
      if (res.refundedAmount != null) totalRefunded += res.refundedAmount;
    }
    return {
      ok: true,
      removed: rows.length,
      totalRefunded: Number(totalRefunded.toFixed(2)),
      details,
    };
  }
}
