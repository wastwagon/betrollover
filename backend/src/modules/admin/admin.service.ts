import { Injectable, BadRequestException, ForbiddenException, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, DataSource, Between, Like } from 'typeorm';
import { AuthService } from '../auth/auth.service';
import { User, UserRole, UserStatus } from '../users/entities/user.entity';
import { UserWallet } from '../wallet/entities/user-wallet.entity';
import { WalletTransaction } from '../wallet/entities/wallet-transaction.entity';
import { AccumulatorTicket } from '../accumulators/entities/accumulator-ticket.entity';
import { PickMarketplace } from '../accumulators/entities/pick-marketplace.entity';
import { EscrowFund } from '../accumulators/entities/escrow-fund.entity';
import { TipsterRequest } from '../users/entities/tipster-request.entity';
import { Notification } from '../notifications/entities/notification.entity';
import { UserPurchasedPick } from '../accumulators/entities/user-purchased-pick.entity';
import { DepositRequest } from '../wallet/entities/deposit-request.entity';
import { WithdrawalRequest } from '../wallet/entities/withdrawal-request.entity';
import { PayoutMethod } from '../wallet/entities/payout-method.entity';
import { normalizeExternalTxHash } from '../wallet/crypto-payout';
import { SettlementService } from '../accumulators/settlement.service';
import { OddsApiSettlementService } from '../odds-api/odds-api-settlement.service';
import { VolleyballSyncService } from '../volleyball/volleyball-sync.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ContentService } from '../content/content.service';
import { EmailService } from '../email/email.service';
import { WalletService } from '../wallet/wallet.service';
import { SmtpSettings } from '../email/entities/smtp-settings.entity';
import { ApiSettings } from './entities/api-settings.entity';
import { getSportApiBaseUrl } from '../../config/sports.config';
import { PaystackSettings } from '../wallet/entities/paystack-settings.entity';
import { Tipster } from '../predictions/entities/tipster.entity';
import { SportEvent } from '../sport-events/entities/sport-event.entity';
import { Prediction } from '../predictions/entities/prediction.entity';
import { PredictionFixture } from '../predictions/entities/prediction-fixture.entity';
import { TipstersApiService } from '../predictions/tipsters-api.service';
import { ResultTrackerService } from '../predictions/result-tracker.service';
import { SyncStatus } from '../fixtures/entities/sync-status.entity';
import { AuditService } from '../audit/audit.service';
import { clampPlatformCommissionPercent, splitGrossForTipsterPayout } from '../../common/platform-commission';
import { SubscriptionEscrow } from '../subscriptions/entities/subscription-escrow.entity';
import { AccumulatorsService } from '../accumulators/accumulators.service';
import {
  ACCA_GENERATOR_LEGS_MAX,
  ACCA_GENERATOR_LEGS_MIN,
} from '../acca-generator/acca-generator.constants';
import { UsersService } from '../users/users.service';
import { classifyPaystackSecret, pickPaystackSecret } from '../wallet/paystack-keys';

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly auditService: AuditService,
    private readonly usersService: UsersService,
    @InjectRepository(SyncStatus)
    private syncStatusRepo: Repository<SyncStatus>,
    @InjectRepository(User)
    private usersRepo: Repository<User>,
    @InjectRepository(TipsterRequest)
    private tipsterRequestRepo: Repository<TipsterRequest>,
    @InjectRepository(SmtpSettings)
    private smtpRepo: Repository<SmtpSettings>,
    @InjectRepository(ApiSettings)
    private apiSettingsRepo: Repository<ApiSettings>,
    @InjectRepository(PaystackSettings)
    private paystackSettingsRepo: Repository<PaystackSettings>,
    @InjectRepository(UserWallet)
    private walletsRepo: Repository<UserWallet>,
    @InjectRepository(WalletTransaction)
    private txRepo: Repository<WalletTransaction>,
    @InjectRepository(AccumulatorTicket)
    private ticketRepo: Repository<AccumulatorTicket>,
    @InjectRepository(PickMarketplace)
    private marketplaceRepo: Repository<PickMarketplace>,
    @InjectRepository(EscrowFund)
    private escrowRepo: Repository<EscrowFund>,
    @InjectRepository(SubscriptionEscrow)
    private subscriptionEscrowRepo: Repository<SubscriptionEscrow>,
    @InjectRepository(Notification)
    private notificationRepo: Repository<Notification>,
    @InjectRepository(UserPurchasedPick)
    private purchasedRepo: Repository<UserPurchasedPick>,
    @InjectRepository(DepositRequest)
    private depositRepo: Repository<DepositRequest>,
    @InjectRepository(WithdrawalRequest)
    private withdrawalRepo: Repository<WithdrawalRequest>,
    @InjectRepository(PayoutMethod)
    private payoutMethodRepo: Repository<PayoutMethod>,
    @InjectRepository(SportEvent)
    private sportEventRepo: Repository<SportEvent>,
    private settlementService: SettlementService,
    private oddsApiSettlementService: OddsApiSettlementService,
    private volleyballSyncService: VolleyballSyncService,
    private notificationsService: NotificationsService,
    private contentService: ContentService,
    private emailService: EmailService,
    private walletService: WalletService,
    private authService: AuthService,
    private dataSource: DataSource,
    @InjectRepository(Prediction)
    private predictionRepo: Repository<Prediction>,
    @InjectRepository(PredictionFixture)
    private predictionFixtureRepo: Repository<PredictionFixture>,
    private tipstersApiService: TipstersApiService,
    private resultTrackerService: ResultTrackerService,
    private readonly accumulatorsService: AccumulatorsService,
  ) { }

  async getStats() {
    const [memberAccounts, activeTipsterProfiles, totalWallets, totalBalance] = await Promise.all([
      this.usersRepo.count({ where: [{ role: UserRole.USER }, { role: UserRole.TIPSTER }] }),
      this.dataSource.getRepository(Tipster).count({ where: { isActive: true } }),
      this.walletsRepo.count(),
      this.walletsRepo
        .createQueryBuilder('w')
        .select('COALESCE(SUM(w.balance), 0)', 'total')
        .getRawOne()
        .then((r) => Number(r?.total ?? 0)),
    ]);

    const [totalPicks, activeMarketplace, liveMarketplace] = await Promise.all([
      this.ticketRepo.count(),
      this.marketplaceRepo.count({ where: { status: 'active' } }),
      this.accumulatorsService.getLiveMarketplaceCount(),
    ]);

    const [totalPurchases, totalDeposits, totalWithdrawals, pendingDeposits, pendingWithdrawals] = await Promise.all([
      this.purchasedRepo.count(),
      this.depositRepo.count(),
      this.withdrawalRepo.count(),
      this.depositRepo.count({ where: { status: 'pending' } }),
      this.withdrawalRepo.count({ where: { status: In(['pending', 'processing']) } }),
    ]);

    const [escrowHeld, subscriptionEscrowHeld] = await Promise.all([
      this.escrowRepo
        .createQueryBuilder('e')
        .where('e.status = :status', { status: 'held' })
        .select('COALESCE(SUM(e.amount), 0)', 'total')
        .getRawOne()
        .then((r) => Number(r?.total ?? 0)),
      this.subscriptionEscrowRepo
        .createQueryBuilder('se')
        .where('se.status = :status', { status: 'held' })
        .select('COALESCE(SUM(se.amount), 0)', 'total')
        .getRawOne()
        .then((r) => Number(r?.total ?? 0)),
    ]);
    const escrowHeldTotal = Number((escrowHeld + subscriptionEscrowHeld).toFixed(2));

    const totalRevenue = await this.purchasedRepo
      .createQueryBuilder('p')
      .select('COALESCE(SUM(p.purchase_price), 0)', 'total')
      .getRawOne()
      .then((r) => Number(r?.total ?? 0));

    const mpRows = await this.dataSource.query(
      `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(up.purchase_price), 0) AS rev
       FROM user_purchased_picks up
       INNER JOIN pick_marketplace pm ON pm.accumulator_id = up.accumulator_id`,
    );
    const mpRow = mpRows[0] ?? {};

    return {
      users: { total: memberAccounts, tipsters: activeTipsterProfiles },
      wallets: { count: totalWallets, totalBalance },
      picks: { total: totalPicks, activeMarketplace, liveMarketplace },
      escrow: {
        held: escrowHeldTotal,
        heldPick: escrowHeld,
        heldSubscription: subscriptionEscrowHeld,
      },
      purchases: {
        total: totalPurchases,
        revenue: totalRevenue,
        marketplaceCount: Number(mpRow.cnt ?? 0),
        marketplaceRevenue: Number(Number(mpRow.rev ?? 0).toFixed(2)),
      },
      deposits: { total: totalDeposits, pending: pendingDeposits },
      withdrawals: { total: totalWithdrawals, pending: pendingWithdrawals },
    };
  }

  async getUsers(params: { role?: string; status?: string; search?: string; page?: number; limit?: number }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(50, Math.max(10, params.limit ?? 20));
    const skip = (page - 1) * limit;

    const qb = this.usersRepo.createQueryBuilder('u')
      .select(['u.id', 'u.username', 'u.email', 'u.contactEmail', 'u.displayName', 'u.avatar', 'u.role', 'u.status', 'u.createdAt'])
      .orderBy('u.createdAt', 'DESC');

    if (params.role) qb.andWhere('u.role = :role', { role: params.role });
    if (params.status) qb.andWhere('u.status = :status', { status: params.status });
    if (params.search) {
      qb.andWhere('(u.email ILIKE :q OR u.contactEmail ILIKE :q OR u.username ILIKE :q OR u.displayName ILIKE :q)', {
        q: `%${params.search}%`,
      });
    }

    const [items, total] = await qb.skip(skip).take(limit).getManyAndCount();

    // Attach tipster performance stats, totalPicks, and canDelete (for permanent delete when no picks/purchases/balance)
    const enriched = await Promise.all(
      items.map(async (u) => {
        let extra: Record<string, unknown> = { totalPicks: 0, canDelete: false };
        if (u.role === 'tipster' || u.role === 'admin' || u.role === 'user') {
          try {
            const [statsRaw, commRaw, safetyRaw] = await Promise.all([
              this.dataSource.query(
                `SELECT
                   COUNT(*) FILTER (WHERE result='won')  AS won,
                   COUNT(*) FILTER (WHERE result='lost') AS lost,
                   COUNT(*) FILTER (WHERE result IN ('won','lost')) AS settled,
                   COALESCE(SUM(CASE WHEN result='won' THEN total_odds ELSE 0 END),0) AS sum_odds_won,
                   COUNT(*) AS total_picks
                 FROM accumulator_tickets
                 WHERE user_id=$1 AND result IN ('won','lost','void')`,
                [u.id],
              ),
              this.dataSource.query(
                `SELECT COALESCE(SUM(amount),0) AS total FROM wallet_transactions
                 WHERE user_id=$1 AND type='commission' AND status='completed'
                   AND reference LIKE 'commission-%'`,
                [u.id],
              ),
              this.dataSource.query(
                `SELECT
                   (SELECT COUNT(*) FROM user_purchased_picks WHERE user_id=$1) AS purchases,
                   (SELECT COALESCE(balance,0) FROM user_wallets WHERE user_id=$1) AS balance`,
                [u.id],
              ),
            ]);
            const s = statsRaw[0] ?? {};
            const won = Number(s.won ?? 0);
            const lost = Number(s.lost ?? 0);
            const settled = Number(s.settled ?? 0);
            const totalPicks = Number(s.total_picks ?? 0);
            const winRate = settled > 0 ? (won / settled) * 100 : null;
            const roi = settled > 0
              ? ((Number(s.sum_odds_won ?? 0) - settled) / settled) * 100
              : null;
            const purchases = Number(safetyRaw[0]?.purchases ?? 0);
            const balance = Number(safetyRaw[0]?.balance ?? 0);
            const canDelete = u.role !== 'admin';
            const cannotDeleteReason = u.role === 'admin' ? 'Admin account' : null;
            extra = {
              wonPicks: won,
              lostPicks: lost,
              winRate: winRate !== null ? Number(winRate.toFixed(1)) : null,
              roi: roi !== null ? Number(roi.toFixed(2)) : null,
              totalCommissionPaid: Number(commRaw[0]?.total ?? 0),
              totalPicks,
              canDelete,
              cannotDeleteReason,
            };
          } catch {
            // keep default extra
          }
        } else {
          extra = {
            totalPicks: 0,
            canDelete: u.role !== 'admin',
            cannotDeleteReason: u.role === 'admin' ? 'Admin account' : null,
          };
        }
        return { ...u, ...extra };
      }),
    );

    return { items: enriched, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  /**
   * Permanently delete a user and all their data (picks, purchases, wallet, escrow, etc.).
   * Also deletes their tipster row so they disappear from the tipsters list (Google/Apple users
   * and other human tipsters). DB ON DELETE CASCADE / SET NULL handles related rows.
   */
  async deleteUser(adminId: number, userId: number): Promise<{ deleted: boolean }> {
    const user = await this.usersRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.role === 'admin') throw new ForbiddenException('Cannot delete an admin user');

    await this.authService.logoutAllForUser(userId);
    // Remove tipster row so deleted user no longer appears in tipsters list (tipsters.user_id is ON DELETE SET NULL, so we must delete the tipster explicitly)
    const tipsterRepo = this.dataSource.getRepository(Tipster);
    const tipsterDelete = await tipsterRepo.delete({ userId });
    await this.usersRepo.delete(userId);
    await this.auditService.log(adminId, 'user_deleted', 'user', userId, {
      email: user.email,
      username: user.username,
    });
    if ((tipsterDelete.affected ?? 0) > 0) {
      await this.resultTrackerService.updateLeaderboardNow().catch((err) => {
        this.logger.warn(`Leaderboard refresh after user delete: ${err?.message}`);
      });
    }
    return { deleted: true };
  }

  async updateUser(adminId: number, id: number, data: { role?: string; status?: string; avatar?: string | null }) {
    const user = await this.usersRepo.findOne({ where: { id } });
    if (!user) return null;
    const prevStatus = user.status;
    if (data.role) user.role = data.role as UserRole;
    if (data.status) user.status = data.status as UserStatus;
    if (data.avatar !== undefined) {
      user.avatar = data.avatar || null;
      await this.syncAvatarToTipster(id, user.avatar);
    }
    await this.usersRepo.save(user);

    // Tipster role (or publishing sellers) need a public tipsters profile for browse/leaderboard.
    if (user.role === UserRole.TIPSTER || user.role === UserRole.ADMIN) {
      await this.usersService.ensureTipsterProfileForUserId(id).catch((err) => {
        this.logger.warn(`ensureTipsterProfileForUserId(${id}) after admin update: ${err?.message}`);
      });
    }

    if (data.status !== undefined && user.status !== prevStatus) {
      const tipsterRepo = this.dataSource.getRepository(Tipster);
      const linkedTipster = await tipsterRepo.findOne({ where: { userId: id }, select: ['id'] });
      if (linkedTipster) {
        await this.resultTrackerService.updateLeaderboardNow().catch((err) => {
          this.logger.warn(`Leaderboard refresh after user ${id} status change: ${err?.message}`);
        });
      }
    }
    if (data.role || data.status) {
      await this.auditService.log(adminId, data.role ? 'user_role_change' : 'user_status_change', 'user', id, {
        role: data.role ?? user.role,
        status: data.status ?? user.status,
      });
    }
    return user;
  }

  private async syncAvatarToTipster(userId: number, avatarUrl: string | null): Promise<void> {
    const tipster = await this.dataSource.getRepository(Tipster).findOne({ where: { userId } });
    if (tipster) {
      tipster.avatarUrl = avatarUrl;
      await this.dataSource.getRepository(Tipster).save(tipster);
    }
  }

  async getEscrow() {
    const apiRow = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    const commissionRate = clampPlatformCommissionPercent(apiRow?.platformCommissionRate);

    const [funds, subEscrows] = await Promise.all([
      this.escrowRepo.find({
        order: { createdAt: 'DESC' },
        take: 100,
      }),
      this.subscriptionEscrowRepo.find({
        order: { createdAt: 'DESC' },
        take: 100,
        relations: ['subscription', 'subscription.user', 'subscription.package'],
      }),
    ]);

    let rows: Array<Record<string, unknown>> = [];
    if (funds.length > 0) {
      const buyerIds = [...new Set(funds.map((f) => f.userId))];
      const pickIds = [...new Set(funds.map((f) => f.pickId))];
      const tickets =
        pickIds.length > 0
          ? await this.ticketRepo.find({
              where: { id: In(pickIds) },
              select: ['id', 'userId', 'title'],
            })
          : [];
      const tipsterUserIds = [...new Set(tickets.map((t) => t.userId))];
      const allUserIds = [...new Set([...buyerIds, ...tipsterUserIds])];
      const users =
        allUserIds.length > 0
          ? await this.usersRepo.find({
              where: { id: In(allUserIds) },
              select: ['id', 'displayName', 'username', 'email'],
            })
          : [];
      const userMap = new Map(users.map((u) => [u.id, u]));
      const ticketMap = new Map(tickets.map((t) => [t.id, t]));

      rows = funds.map((f) => {
        const ticket = ticketMap.get(f.pickId);
        const tipsterUserId = ticket?.userId;
        const buyer = userMap.get(f.userId);
        const tipster = tipsterUserId != null ? userMap.get(tipsterUserId) : undefined;
        const gross = Number(f.amount);
        const refunded = f.status === 'refunded';
        const split = refunded
          ? { commission: 0, netPayout: 0 }
          : splitGrossForTipsterPayout(gross, commissionRate);
        return {
          source: 'marketplace_pick' as const,
          ...f,
          buyerDisplayName: buyer?.displayName ?? null,
          buyerUsername: buyer?.username ?? null,
          buyerEmail: buyer?.email ?? null,
          tipsterDisplayName: tipster?.displayName ?? null,
          tipsterUsername: tipster?.username ?? null,
          tipsterUserId: tipsterUserId ?? null,
          pickTitle: ticket?.title ?? null,
          tipsterShareGhs: split.netPayout,
          platformCommissionGhs: split.commission,
          escrowBreakdownNote: refunded
            ? 'refunded'
            : f.status === 'held'
              ? 'if_won'
              : 'released',
        };
      });
    }

    const subBuyerIds = subEscrows
      .map((e) => e.subscription?.userId)
      .filter((id): id is number => typeof id === 'number');
    const subTipsterIds = subEscrows
      .map((e) => e.subscription?.package?.tipsterUserId)
      .filter((id): id is number => typeof id === 'number');
    const subUserIds = [...new Set([...subBuyerIds, ...subTipsterIds])];
    const subUsers =
      subUserIds.length > 0
        ? await this.usersRepo.find({
            where: { id: In(subUserIds) },
            select: ['id', 'displayName', 'username', 'email'],
          })
        : [];
    const subUserMap = new Map(subUsers.map((u) => [u.id, u]));

    const subscriptionFunds = subEscrows.map((e) => {
      const sub = e.subscription;
      const gross = Number(e.amount);
      const refunded = e.status === 'refunded';
      const storedNet = e.releasedTipsterNet != null ? Number(e.releasedTipsterNet) : null;
      const storedFee = e.releasedPlatformFee != null ? Number(e.releasedPlatformFee) : null;
      let tipsterShareGhs = 0;
      let platformCommissionGhs = 0;
      if (refunded) {
        tipsterShareGhs = 0;
        platformCommissionGhs = 0;
      } else if (
        e.status === 'released' &&
        storedNet != null &&
        storedFee != null &&
        Number.isFinite(storedNet) &&
        Number.isFinite(storedFee)
      ) {
        tipsterShareGhs = storedNet;
        platformCommissionGhs = storedFee;
      } else if (e.status === 'held') {
        const r = clampPlatformCommissionPercent(e.commissionRatePercentAtPurchase ?? commissionRate);
        const split = splitGrossForTipsterPayout(gross, r);
        tipsterShareGhs = split.netPayout;
        platformCommissionGhs = split.commission;
      } else {
        const r = clampPlatformCommissionPercent(e.releasedCommissionRatePercent ?? commissionRate);
        const split = splitGrossForTipsterPayout(gross, r);
        tipsterShareGhs = split.netPayout;
        platformCommissionGhs = split.commission;
      }
      const buyer = sub ? subUserMap.get(sub.userId) : undefined;
      const tipsterUid = sub?.package?.tipsterUserId;
      const tipster = tipsterUid != null ? subUserMap.get(tipsterUid) : undefined;
      return {
        source: 'vip_subscription' as const,
        id: e.id,
        subscriptionId: sub?.id ?? null,
        userId: sub?.userId ?? 0,
        amount: gross,
        status: e.status,
        createdAt: e.createdAt,
        packageName: sub?.package?.name ?? null,
        buyerDisplayName: buyer?.displayName ?? null,
        buyerUsername: buyer?.username ?? null,
        buyerEmail: buyer?.email ?? null,
        tipsterDisplayName: tipster?.displayName ?? null,
        tipsterUsername: tipster?.username ?? null,
        tipsterUserId: tipsterUid ?? null,
        tipsterShareGhs,
        platformCommissionGhs,
        escrowBreakdownNote: refunded
          ? 'refunded'
          : e.status === 'held'
            ? 'if_period_end'
            : 'released',
      };
    });

    return { commissionRatePercent: commissionRate, funds: rows, subscriptionFunds };
  }

  async getWallets() {
    return this.walletsRepo.find({
      relations: ['user'],
      select: { user: { id: true, email: true, displayName: true } },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  async getWalletTransactions(params: { userId?: number; type?: string; limit?: number }) {
    const limit = Math.min(100, params.limit ?? 50);
    const qb = this.txRepo.createQueryBuilder('t')
      .orderBy('t.createdAt', 'DESC')
      .take(limit);
    if (params.userId) qb.andWhere('t.userId = :userId', { userId: params.userId });
    if (params.type) qb.andWhere('t.type = :type', { type: params.type });
    return qb.getMany();
  }

  async getSettings() {
    // Check both database and environment variable for backward compatibility
    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    const envApiKey = process.env.API_SPORTS_KEY;

    // If no DB record exists but env var is set, create one
    if (!apiSettings && envApiKey) {
      apiSettings = this.apiSettingsRepo.create({
        id: 1,
        apiSportsKey: envApiKey,
        isActive: true,
        minimumROI: 20.0,
      });
      await this.apiSettingsRepo.save(apiSettings);
    }

    // Use DB value if available, otherwise fall back to env
    const apiKey = apiSettings?.apiSportsKey || envApiKey || '';

    return {
      apiSportsConfigured: !!(apiKey && apiKey.trim().length > 0),
      apiSportsKey: apiSettings?.apiSportsKey || null,
      dailyRequestsUsed: apiSettings?.dailyRequestsUsed || 0,
      dailyRequestsLimit: apiSettings?.dailyRequestsLimit || 0,
      lastTestDate: apiSettings?.lastTestDate || null,
      isActive: apiSettings?.isActive || false,
      minimumROI: Number(apiSettings?.minimumROI ?? 20.0),
      minimumWinRate: Number(apiSettings?.minimumWinRate ?? 30.0),
      maxCouponsPerDay: Math.max(0, Math.floor(Number(apiSettings?.maxCouponsPerDay ?? 0))),
      aiMaxCouponsPerDay: Math.min(
        50,
        Math.max(1, Math.floor(Number(apiSettings?.aiMaxCouponsPerDay ?? 2))),
      ),
      aiMarketplaceCouponPrice: Math.round(Number(apiSettings?.aiMarketplaceCouponPrice ?? 5.0) * 100) / 100,
      platformCommissionRate: clampPlatformCommissionPercent(apiSettings?.platformCommissionRate),
      streamAlertThresholds: this.mapStreamAlertThresholds(apiSettings),
      accaGenerator: this.mapAccaGeneratorSettings(apiSettings),
      currency: 'GHS',
      country: 'Ghana',
      appName: 'BetRollover',
    };
  }

  private mapAccaGeneratorSettings(row: ApiSettings | null): {
    enabled: boolean;
    minLegs: number;
    maxLegs: number;
    dailyGenerations: number;
    legsCeiling: number;
  } {
    const minLegs = Math.min(
      ACCA_GENERATOR_LEGS_MAX,
      Math.max(ACCA_GENERATOR_LEGS_MIN, Math.floor(Number(row?.accaGeneratorMinLegs ?? 2))),
    );
    let maxLegs = Math.min(
      ACCA_GENERATOR_LEGS_MAX,
      Math.max(ACCA_GENERATOR_LEGS_MIN, Math.floor(Number(row?.accaGeneratorMaxLegs ?? 8))),
    );
    if (maxLegs < minLegs) maxLegs = minLegs;
    return {
      enabled: row?.accaGeneratorEnabled !== false,
      minLegs,
      maxLegs,
      dailyGenerations: Math.max(0, Math.floor(Number(row?.accaGeneratorDailyGenerations ?? 10))),
      legsCeiling: ACCA_GENERATOR_LEGS_MAX,
    };
  }

  async updateAccaGeneratorSettings(body: {
    enabled?: boolean;
    minLegs?: number;
    maxLegs?: number;
    dailyGenerations?: number;
  }): Promise<{
    enabled: boolean;
    minLegs: number;
    maxLegs: number;
    dailyGenerations: number;
    legsCeiling: number;
  }> {
    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    if (!apiSettings) {
      apiSettings = this.apiSettingsRepo.create({ id: 1 });
    }

    if (body.enabled !== undefined) {
      apiSettings.accaGeneratorEnabled = !!body.enabled;
    }

    const current = this.mapAccaGeneratorSettings(apiSettings);
    const minLegs =
      body.minLegs !== undefined
        ? Math.floor(Number(body.minLegs))
        : current.minLegs;
    const maxLegs =
      body.maxLegs !== undefined
        ? Math.floor(Number(body.maxLegs))
        : current.maxLegs;
    const dailyGenerations =
      body.dailyGenerations !== undefined
        ? Math.floor(Number(body.dailyGenerations))
        : current.dailyGenerations;

    if (
      !Number.isFinite(minLegs) ||
      minLegs < ACCA_GENERATOR_LEGS_MIN ||
      minLegs > ACCA_GENERATOR_LEGS_MAX
    ) {
      throw new BadRequestException(
        `minLegs must be between ${ACCA_GENERATOR_LEGS_MIN} and ${ACCA_GENERATOR_LEGS_MAX}`,
      );
    }
    if (
      !Number.isFinite(maxLegs) ||
      maxLegs < ACCA_GENERATOR_LEGS_MIN ||
      maxLegs > ACCA_GENERATOR_LEGS_MAX
    ) {
      throw new BadRequestException(
        `maxLegs must be between ${ACCA_GENERATOR_LEGS_MIN} and ${ACCA_GENERATOR_LEGS_MAX}`,
      );
    }
    if (maxLegs < minLegs) {
      throw new BadRequestException('maxLegs must be greater than or equal to minLegs');
    }
    if (!Number.isFinite(dailyGenerations) || dailyGenerations < 0 || dailyGenerations > 500) {
      throw new BadRequestException('dailyGenerations must be between 0 and 500 (0 = unlimited)');
    }

    apiSettings.accaGeneratorMinLegs = minLegs;
    apiSettings.accaGeneratorMaxLegs = maxLegs;
    apiSettings.accaGeneratorDailyGenerations = dailyGenerations;
    await this.apiSettingsRepo.save(apiSettings);
    return this.mapAccaGeneratorSettings(apiSettings);
  }

  private mapStreamAlertThresholds(row: ApiSettings | null): {
    warnActiveConnections: number;
    criticalActiveConnections: number;
    warnEventsPerMinute: number;
    warnAvgPayloadBytes: number;
    warnStaleSeconds: number;
    criticalStaleSeconds: number;
  } {
    return {
      warnActiveConnections: Number(row?.streamWarnActiveConnections ?? 120),
      criticalActiveConnections: Number(row?.streamCriticalActiveConnections ?? 250),
      warnEventsPerMinute: Number(row?.streamWarnEventsPerMinute ?? 80),
      warnAvgPayloadBytes: Number(row?.streamWarnAvgPayloadBytes ?? 10_000),
      warnStaleSeconds: Number(row?.streamWarnStaleSeconds ?? 90),
      criticalStaleSeconds: Number(row?.streamCriticalStaleSeconds ?? 180),
    };
  }

  async updateStreamAlertThresholds(body: {
    warnActiveConnections: number;
    criticalActiveConnections: number;
    warnEventsPerMinute: number;
    warnAvgPayloadBytes: number;
    warnStaleSeconds: number;
    criticalStaleSeconds: number;
  }): Promise<{
    warnActiveConnections: number;
    criticalActiveConnections: number;
    warnEventsPerMinute: number;
    warnAvgPayloadBytes: number;
    warnStaleSeconds: number;
    criticalStaleSeconds: number;
  }> {
    const w = Math.floor(Number(body.warnActiveConnections));
    const c = Math.floor(Number(body.criticalActiveConnections));
    const em = Math.floor(Number(body.warnEventsPerMinute));
    const ap = Math.floor(Number(body.warnAvgPayloadBytes));
    const ws = Math.floor(Number(body.warnStaleSeconds));
    const cs = Math.floor(Number(body.criticalStaleSeconds));
    const nums = [w, c, em, ap, ws, cs];
    if (nums.some((n) => !Number.isFinite(n) || n < 1)) {
      throw new BadRequestException('All stream alert thresholds must be integers ≥ 1');
    }
    if (w >= c) {
      throw new BadRequestException('warnActiveConnections must be less than criticalActiveConnections');
    }
    if (ws >= cs) {
      throw new BadRequestException('warnStaleSeconds must be less than criticalStaleSeconds');
    }
    if (c > 500_000 || em > 10_000 || ap > 10_000_000 || cs > 86400) {
      throw new BadRequestException('One or more threshold values exceed safe maximums');
    }

    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    if (!apiSettings) {
      apiSettings = this.apiSettingsRepo.create({ id: 1 });
    }
    apiSettings.streamWarnActiveConnections = w;
    apiSettings.streamCriticalActiveConnections = c;
    apiSettings.streamWarnEventsPerMinute = em;
    apiSettings.streamWarnAvgPayloadBytes = ap;
    apiSettings.streamWarnStaleSeconds = ws;
    apiSettings.streamCriticalStaleSeconds = cs;
    await this.apiSettingsRepo.save(apiSettings);
    return this.mapStreamAlertThresholds(apiSettings);
  }

  async updateMinimumROI(minimumROI: number): Promise<ApiSettings> {
    if (minimumROI < 0 || minimumROI > 1000) {
      throw new BadRequestException('Minimum ROI must be between 0 and 1000');
    }
    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    if (!apiSettings) {
      apiSettings = this.apiSettingsRepo.create({ id: 1 });
    }
    apiSettings.minimumROI = minimumROI;
    return this.apiSettingsRepo.save(apiSettings);
  }

  async updateMinimumWinRate(minimumWinRate: number): Promise<ApiSettings> {
    if (minimumWinRate < 0 || minimumWinRate > 100) {
      throw new BadRequestException('Minimum win rate must be between 0 and 100');
    }
    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    if (!apiSettings) {
      apiSettings = this.apiSettingsRepo.create({ id: 1 });
    }
    apiSettings.minimumWinRate = minimumWinRate;
    return this.apiSettingsRepo.save(apiSettings);
  }

  async updateAiMarketplaceCouponPrice(aiMarketplaceCouponPrice: number): Promise<ApiSettings> {
    if (aiMarketplaceCouponPrice < 0 || aiMarketplaceCouponPrice > 10000) {
      throw new BadRequestException('AI marketplace pick price must be between 0 and 10000 GHS (0 = always free)');
    }
    const rounded = Math.round(Number(aiMarketplaceCouponPrice) * 100) / 100;
    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    if (!apiSettings) {
      apiSettings = this.apiSettingsRepo.create({ id: 1 });
    }
    apiSettings.aiMarketplaceCouponPrice = rounded;
    return this.apiSettingsRepo.save(apiSettings);
  }

  async updateMaxCouponsPerDay(maxCouponsPerDay: number): Promise<ApiSettings> {
    const n = Math.floor(Number(maxCouponsPerDay));
    if (!Number.isFinite(n) || n < 0 || n > 500) {
      throw new BadRequestException('Max picks per day must be between 0 and 500 (0 = unlimited)');
    }
    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    if (!apiSettings) {
      apiSettings = this.apiSettingsRepo.create({ id: 1 });
    }
    apiSettings.maxCouponsPerDay = n;
    return this.apiSettingsRepo.save(apiSettings);
  }

  async updateAiMaxCouponsPerDay(aiMaxCouponsPerDay: number): Promise<ApiSettings> {
    const n = Math.floor(Number(aiMaxCouponsPerDay));
    if (!Number.isFinite(n) || n < 1 || n > 50) {
      throw new BadRequestException('AI max picks per day must be between 1 and 50');
    }
    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    if (!apiSettings) {
      apiSettings = this.apiSettingsRepo.create({ id: 1 });
    }
    apiSettings.aiMaxCouponsPerDay = n;
    return this.apiSettingsRepo.save(apiSettings);
  }

  async updateCommissionRate(platformCommissionRate: number): Promise<{ platformCommissionRate: number }> {
    if (platformCommissionRate < 0 || platformCommissionRate > 50) {
      throw new BadRequestException('Commission rate must be between 0 and 50');
    }
    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
    if (!apiSettings) {
      apiSettings = this.apiSettingsRepo.create({ id: 1 });
    }
    apiSettings.platformCommissionRate = platformCommissionRate;
    await this.apiSettingsRepo.save(apiSettings);
    return { platformCommissionRate };
  }

  /** Get total platform commission revenue (all time and by period) */
  async getCommissionRevenue(): Promise<{
    allTime: number;
    last30d: number;
    last7d: number;
    recentTransactions: Array<{ id: number; amount: number; reference: string | null; description: string | null; createdAt: Date; userId: number; username: string | null; displayName: string | null }>;
  }> {
    const now = new Date();
    const d30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const d7  = new Date(now.getTime() -  7 * 24 * 60 * 60 * 1000);

    const [allTime, last30d, last7d, recentTransactions] = await Promise.all([
      this.txRepo.createQueryBuilder('t')
        .select('COALESCE(SUM(t.amount), 0)', 'total')
        .where("t.type = 'commission' AND t.status = 'completed' AND t.reference LIKE 'commission-%'")
        .getRawOne<{ total: string }>(),
      this.txRepo.createQueryBuilder('t')
        .select('COALESCE(SUM(t.amount), 0)', 'total')
        .where(
          "t.type = 'commission' AND t.status = 'completed' AND t.reference LIKE 'commission-%' AND t.created_at >= :d",
          { d: d30 },
        )
        .getRawOne<{ total: string }>(),
      this.txRepo.createQueryBuilder('t')
        .select('COALESCE(SUM(t.amount), 0)', 'total')
        .where(
          "t.type = 'commission' AND t.status = 'completed' AND t.reference LIKE 'commission-%' AND t.created_at >= :d",
          { d: d7 },
        )
        .getRawOne<{ total: string }>(),
      this.txRepo.find({
        where: { type: 'commission', status: 'completed', reference: Like('commission-%') },
        order: { createdAt: 'DESC' },
        take: 50,
        select: ['id', 'amount', 'reference', 'description', 'createdAt', 'userId'],
      }),
    ]);

    const tipsterIds = [...new Set(recentTransactions.map((t) => t.userId))];
    const tipsters = tipsterIds.length
      ? await this.usersRepo.find({ where: { id: In(tipsterIds) }, select: ['id', 'username', 'displayName'] })
      : [];
    const byId = new Map(tipsters.map((u) => [u.id, u]));

    return {
      allTime:  Number(allTime?.total  ?? 0),
      last30d:  Number(last30d?.total  ?? 0),
      last7d:   Number(last7d?.total   ?? 0),
      recentTransactions: recentTransactions.map((t) => ({
        ...t,
        username: byId.get(t.userId)?.username ?? null,
        displayName: byId.get(t.userId)?.displayName ?? null,
      })),
    };
  }

  async updateApiSportsKey(key: string): Promise<ApiSettings> {
    let apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });

    if (!apiSettings) {
      apiSettings = this.apiSettingsRepo.create({ id: 1 });
    }

    apiSettings.apiSportsKey = key.trim();
    apiSettings.isActive = !!key.trim();

    return await this.apiSettingsRepo.save(apiSettings);
  }

  async testApiSportsConnection(key?: string): Promise<{ success: boolean; message: string; usage?: { used: number; limit: number } }> {
    const apiKey = key || (await this.apiSettingsRepo.findOne({ where: { id: 1 } }))?.apiSportsKey || process.env.API_SPORTS_KEY || '';

    if (!apiKey) {
      return { success: false, message: 'API key not configured' };
    }

    try {
      // Make a simple API call to test the connection
      const res = await fetch(`${getSportApiBaseUrl('football')}/status`, {
        headers: { 'x-apisports-key': apiKey },
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        return {
          success: false,
          message: errorData.errors?.[0]?.message || `API returned status ${res.status}`
        };
      }

      const data = await res.json();

      // Check for rate limit headers
      const rateLimitRemaining = res.headers.get('x-ratelimit-requests-remaining');
      const rateLimitLimit = res.headers.get('x-ratelimit-requests-limit');

      // Also check response body for limit info (API-Sports includes it in response)
      let used = 0;
      let limit = 0;

      if (data?.response?.requests) {
        limit = parseInt(String(data.response.requests.limit_day || '0'), 10);
        used = parseInt(String(data.response.requests.current || '0'), 10);
      } else if (rateLimitRemaining !== null && rateLimitLimit !== null) {
        // Fallback to headers if available
        limit = parseInt(String(rateLimitLimit), 10) || 0;
        const remaining = parseInt(String(rateLimitRemaining), 10) || 0;
        used = limit - remaining;
      }

      // Update usage in database
      const apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
      if (apiSettings) {
        apiSettings.lastTestDate = new Date();
        if (limit > 0) {
          apiSettings.dailyRequestsUsed = used;
          apiSettings.dailyRequestsLimit = limit;
        }
        await this.apiSettingsRepo.save(apiSettings);
      }

      return {
        success: true,
        message: 'Connection successful',
        usage: limit > 0 ? {
          used,
          limit,
        } : undefined,
      };
    } catch (error: any) {
      return {
        success: false,
        message: error.message || 'Failed to connect to API-Sports'
      };
    }
  }

  async getApiSportsUsage(): Promise<{ used: number; limit: number; remaining: number } | null> {
    const apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });

    if (!apiSettings || !apiSettings.apiSportsKey) {
      return null;
    }

    return {
      used: apiSettings.dailyRequestsUsed || 0,
      limit: apiSettings.dailyRequestsLimit || 0,
      remaining: (apiSettings.dailyRequestsLimit || 0) - (apiSettings.dailyRequestsUsed || 0),
    };
  }

  async getMarketplace(options?: { priceFilter?: 'free' | 'paid' | 'sold' }) {
    const listingsRaw = await this.marketplaceRepo.find({
      where: { status: 'active' },
      order: { createdAt: 'DESC' },
    });
    const listings = listingsRaw.filter((l) => {
      if (options?.priceFilter === 'free') return Number(l.price) === 0;
      if (options?.priceFilter === 'paid') return Number(l.price) > 0;
      if (options?.priceFilter === 'sold') return Number(l.purchaseCount ?? 0) > 0;
      return true;
    });
    const accIds = listings.map((l) => l.accumulatorId);
    if (accIds.length === 0) return [];
    return this.ticketRepo.find({
      where: { id: In(accIds) },
      relations: ['picks'],
      order: { createdAt: 'DESC' },
    });
  }

  /** Get today's predictions with marketplace price (admin only) */
  async getTodaysPredictionsWithPrices() {
    const { Prediction } = await import('../predictions/entities/prediction.entity');
    const { PredictionFixture } = await import('../predictions/entities/prediction-fixture.entity');
    const today = new Date().toISOString().slice(0, 10);
    const startOfDay = new Date(today + 'T00:00:00.000Z');
    const endOfDay = new Date(today + 'T23:59:59.999Z');
    const predictions = await this.dataSource.getRepository(Prediction).find({
      where: {
        predictionDate: Between(startOfDay, endOfDay),
        status: 'pending',
      },
      relations: ['tipster'],
      order: { combinedOdds: 'ASC' },
    });
    const predIds = predictions.map((p) => p.id);
    const listings = predIds.length
      ? await this.marketplaceRepo.find({ where: { predictionId: In(predIds) } })
      : [];
    const priceMap = new Map(listings.map((l) => [l.predictionId, Number(l.price)]));
    const fixtureRepo = this.dataSource.getRepository(PredictionFixture);
    const enriched = await Promise.all(
      predictions.map(async (p) => {
        const tipster = p.tipster as { username: string; displayName: string; avatarUrl: string | null; roi: number; winRate: number };
        const fixtures = await fixtureRepo.find({
          where: { predictionId: p.id },
          order: { legNumber: 'ASC' },
        });
        return {
          id: p.id,
          prediction_title: p.predictionTitle,
          combined_odds: Number(p.combinedOdds),
          stake_units: Number(p.stakeUnits),
          confidence_level: p.confidenceLevel,
          status: p.status,
          prediction_date: p.predictionDate,
          posted_at: p.postedAt,
          username: tipster?.username ?? '',
          display_name: tipster?.displayName ?? '',
          avatar_url: tipster?.avatarUrl ?? null,
          roi: Number(tipster?.roi ?? 0),
          win_rate: Number(tipster?.winRate ?? 0),
          marketplace_price: priceMap.get(p.id) ?? 0,
          fixtures: fixtures.map((f) => ({
            id: f.id,
            fixture_id: f.fixtureId,
            match_date: f.matchDate,
            league_name: f.leagueName,
            home_team: f.homeTeam,
            away_team: f.awayTeam,
            selected_outcome: f.selectedOutcome,
            selection_odds: Number(f.selectionOdds),
            result_status: f.resultStatus,
            leg_number: f.legNumber,
          })),
        };
      }),
    );
    return { date: today, predictions: enriched };
  }

  /** Set sale price for an AI prediction coupon on the marketplace */
  async setPredictionMarketplacePrice(predictionId: number, price: number) {
    if (price < 0) throw new BadRequestException('Price cannot be negative');
    const listing = await this.marketplaceRepo.findOne({
      where: { predictionId },
    });
    if (!listing) throw new BadRequestException('Prediction not listed on marketplace');
    listing.price = price;
    await this.marketplaceRepo.save(listing);
    return { success: true, predictionId, price };
  }

  /**
   * Diagnostic for settlement debugging. Returns counts of pending picks,
   * finished fixtures/events with scores, orphaned picks (no fixture/event link), and API key status.
   */
  async getSettlementDiagnostic() {
    const [
      pendingFixturePicks,
      pendingEventPicks,
      orphanedPicks,
      ftFixturesWithScores,
      ftEventsWithScores,
      pendingTickets,
      unfinishedFixturesNoScores,
      unfinishedEventsNoScores,
      pendingCornerCardPicksMissingStats,
    ] = await Promise.all([
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM accumulator_picks WHERE result = 'pending' AND fixture_id IS NOT NULL`,
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM accumulator_picks WHERE result = 'pending' AND event_id IS NOT NULL`,
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM accumulator_picks WHERE result = 'pending' AND fixture_id IS NULL AND event_id IS NULL`,
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM fixtures WHERE status = 'FT' AND home_score IS NOT NULL AND away_score IS NOT NULL`,
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM sport_events WHERE status = 'FT' AND home_score IS NOT NULL AND away_score IS NOT NULL`,
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM accumulator_tickets WHERE result = 'pending'`,
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM fixtures WHERE status != 'FT' AND match_date < NOW() - INTERVAL '2 hours' AND (home_score IS NULL OR away_score IS NULL)`,
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM sport_events WHERE status != 'FT' AND event_date < NOW() - INTERVAL '2 hours' AND (home_score IS NULL OR away_score IS NULL)`,
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM accumulator_picks ap
         JOIN fixtures f ON f.id = ap.fixture_id
         WHERE ap.result = 'pending'
           AND f.status IN ('FT', 'AET', 'PEN')
           AND (
             ap.prediction ILIKE '%corner%'
             OR ap.prediction ILIKE '%card%'
             OR ap.prediction ILIKE '%booking%'
           )
           AND (
             f.home_corners IS NULL OR f.away_corners IS NULL
             OR f.home_yellow_cards IS NULL OR f.away_yellow_cards IS NULL
           )`,
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
    ]);

    const apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 }, select: ['apiSportsKey'] });
    const apiSportsKey = apiSettings?.apiSportsKey || process.env.API_SPORTS_KEY || '';
    const oddsApiKey = process.env.ODDS_API_KEY || process.env.TENNIS_ODDS_API_KEY || '';

    const [settlementRow, oddsApiRow] = await Promise.all([
      this.syncStatusRepo.findOne({ where: { syncType: 'settlement' }, select: ['lastSyncAt', 'lastSyncCount'] }),
      this.syncStatusRepo.findOne({ where: { syncType: 'odds_api_results' }, select: ['lastSyncAt', 'lastSyncCount'] }),
    ]);

    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const [stuckFixturePicks, stuckEventPicks, stuckNoScoreSamples] = await Promise.all([
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM accumulator_picks ap
         JOIN fixtures f ON f.id = ap.fixture_id
         WHERE ap.result = 'pending' AND ap.fixture_id IS NOT NULL
         AND f.match_date < $1 AND f.status != 'FT'`,
        [twoHoursAgo],
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS c FROM accumulator_picks ap
         JOIN sport_events e ON e.id = ap.event_id
         WHERE ap.result = 'pending' AND ap.event_id IS NOT NULL
         AND e.event_date < $1 AND e.status != 'FT'`,
        [twoHoursAgo],
      ).then((r) => Number((r as any[])[0]?.c ?? 0)),
      this.dataSource.query(
        `SELECT f.id AS "fixtureId", f.api_id AS "apiId", f.home_team_name AS "homeTeamName",
                f.away_team_name AS "awayTeamName", f.status, f.home_score AS "homeScore",
                f.away_score AS "awayScore", f.match_date AS "matchDate",
                COUNT(ap.id)::int AS "pendingPicks"
         FROM fixtures f
         JOIN accumulator_picks ap ON ap.fixture_id = f.id AND ap.result = 'pending'
         WHERE f.match_date < $1
           AND (f.home_score IS NULL OR f.away_score IS NULL OR f.status NOT IN ('FT', 'AET', 'PEN'))
         GROUP BY f.id, f.api_id, f.home_team_name, f.away_team_name, f.status,
                  f.home_score, f.away_score, f.match_date
         ORDER BY f.match_date ASC
         LIMIT 20`,
        [twoHoursAgo],
      ),
    ]);

    return {
      pendingFixturePicks,
      pendingEventPicks,
      orphanedPicks,
      ftFixturesWithScores,
      ftEventsWithScores,
      pendingTickets,
      unfinishedFixturesNoScores,
      unfinishedEventsNoScores,
      pendingCornerCardPicksMissingStats,
      apiSportsKeyConfigured: !!apiSportsKey,
      oddsApiKeyConfigured: !!oddsApiKey,
      enableScheduling: process.env.ENABLE_SCHEDULING === 'true',
      lastSettlementAt: settlementRow?.lastSyncAt?.toISOString() ?? null,
      lastSettlementCount: settlementRow?.lastSyncCount ?? null,
      lastOddsApiResultsAt: oddsApiRow?.lastSyncAt?.toISOString() ?? null,
      lastOddsApiResultsCount: oddsApiRow?.lastSyncCount ?? null,
      stuckPendingPicksPastCutoff: stuckFixturePicks + stuckEventPicks,
      stuckNoScoreSamples,
    };
  }

  /**
   * Run full settlement: sync Odds API results + API-Sports volleyball results,
   * then settle picks on finished fixtures/events.
   */
  /**
   * Re-grade settled coupons when fixture/event scores were corrected after a mistaken settlement (e.g. API quota).
   * Does not fetch new results — run Fetch Results first if needed.
   */
  async runSettlementReconcile() {
    return this.settlementService.reconcileMisgradedSettlements();
  }

  async runSettlement() {
    const [oddsSync, volleyballSync] = await Promise.all([
      this.oddsApiSettlementService.syncResults(),
      this.volleyballSyncService.updateFinishedVolleyball(),
    ]);
    const settlement = await this.settlementService.runSettlement();
    const now = new Date();
    await Promise.all([
      this.syncStatusRepo.upsert(
        { syncType: 'settlement', status: 'success', lastSyncAt: now, lastSyncCount: settlement.ticketsSettled, lastError: null },
        ['syncType'],
      ),
      this.syncStatusRepo.upsert(
        { syncType: 'odds_api_results', status: 'success', lastSyncAt: now, lastSyncCount: oddsSync.updated, lastError: null },
        ['syncType'],
      ),
    ]);
    return {
      ...settlement,
      oddsApiEventsMarkedFt: oddsSync.updated,
      volleyballEventsMarkedFt: volleyballSync.updated,
    };
  }

  /**
   * Manually mark a sport event as finished and settle picks on it.
   * Use when the Odds API doesn't return results (e.g. match >3 days old; API limit is daysFrom=3).
   */
  async manuallySettleSportEvent(eventId: number, homeScore: number, awayScore: number) {
    const event = await this.sportEventRepo.findOne({
      where: { id: eventId },
      select: ['id', 'sport', 'homeTeam', 'awayTeam', 'status'],
    });
    if (!event) throw new NotFoundException('Sport event not found');
    if (event.status === 'FT') {
      return { message: 'Event already settled', picksUpdated: 0, ticketsSettled: 0 };
    }
    await this.sportEventRepo.update(
      { id: eventId },
      { status: 'FT', homeScore, awayScore, syncedAt: new Date() },
    );
    const settlement = await this.settlementService.runSettlement();
    return { message: 'Event marked FT and settlement run', ...settlement };
  }

  /**
   * Manually mark a football fixture FT with scores and run settlement.
   * Use when API-Sports lags (e.g. WSL Cup still NS / null goals after full time).
   */
  async manuallySettleFixture(
    fixtureId: number,
    homeScore: number,
    awayScore: number,
    opts?: { htHomeScore?: number | null; htAwayScore?: number | null },
  ) {
    const { Fixture } = await import('../fixtures/entities/fixture.entity');
    const fixtureRepo = this.dataSource.getRepository(Fixture);
    const fixture = await fixtureRepo.findOne({
      where: { id: fixtureId },
      select: [
        'id',
        'apiId',
        'homeTeamName',
        'awayTeamName',
        'status',
        'homeScore',
        'awayScore',
        'matchDate',
      ],
    });
    if (!fixture) throw new NotFoundException('Fixture not found');

    const patch: Record<string, unknown> = {
      status: 'FT',
      homeScore,
      awayScore,
      statusElapsed: null,
      syncedAt: new Date(),
    };
    if (
      opts?.htHomeScore != null &&
      opts?.htAwayScore != null &&
      Number.isFinite(opts.htHomeScore) &&
      Number.isFinite(opts.htAwayScore)
    ) {
      patch.htHomeScore = opts.htHomeScore;
      patch.htAwayScore = opts.htAwayScore;
    }

    await fixtureRepo.update({ id: fixtureId }, patch);
    this.logger.log(
      `Manual fixture settle: id=${fixtureId} apiId=${fixture.apiId} ` +
        `${fixture.homeTeamName} vs ${fixture.awayTeamName} → ${homeScore}-${awayScore} (was ${fixture.status})`,
    );
    const settlement = await this.settlementService.runSettlement();
    return {
      message: 'Fixture marked FT and settlement run',
      fixtureId,
      apiId: fixture.apiId,
      score: { home: homeScore, away: awayScore },
      ...settlement,
    };
  }

  /** Same as manuallySettleFixture but lookup by API-Sports fixture id. */
  async manuallySettleFixtureByApiId(
    apiId: number,
    homeScore: number,
    awayScore: number,
    opts?: { htHomeScore?: number | null; htAwayScore?: number | null },
  ) {
    const { Fixture } = await import('../fixtures/entities/fixture.entity');
    const fixtureRepo = this.dataSource.getRepository(Fixture);
    const fixture = await fixtureRepo.findOne({
      where: { apiId },
      select: ['id'],
    });
    if (!fixture) throw new NotFoundException(`Fixture with apiId ${apiId} not found`);
    return this.manuallySettleFixture(fixture.id, homeScore, awayScore, opts);
  }

  /**
   * Batch-write FT scores (by apiId and/or fixtureId), then run settlement once.
   * For API-Sports lag on finished matches (e.g. WSL Cup still NS).
   */
  async applyFixtureScoresAndSettle(
    entries: Array<{
      apiId?: number;
      fixtureId?: number;
      homeScore: number;
      awayScore: number;
      htHomeScore?: number | null;
      htAwayScore?: number | null;
    }>,
  ) {
    if (!entries?.length) throw new BadRequestException('Provide at least one fixture score');
    const { Fixture } = await import('../fixtures/entities/fixture.entity');
    const fixtureRepo = this.dataSource.getRepository(Fixture);
    const applied: Array<{ fixtureId: number; apiId: number; home: number; away: number }> = [];

    for (const entry of entries) {
      const homeScore = Number(entry.homeScore);
      const awayScore = Number(entry.awayScore);
      if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore) || homeScore < 0 || awayScore < 0) {
        throw new BadRequestException('Each entry needs non-negative homeScore and awayScore');
      }
      let fixture =
        entry.fixtureId != null
          ? await fixtureRepo.findOne({
              where: { id: Number(entry.fixtureId) },
              select: ['id', 'apiId', 'homeTeamName', 'awayTeamName', 'status'],
            })
          : null;
      if (!fixture && entry.apiId != null) {
        fixture = await fixtureRepo.findOne({
          where: { apiId: Number(entry.apiId) },
          select: ['id', 'apiId', 'homeTeamName', 'awayTeamName', 'status'],
        });
      }
      if (!fixture) {
        throw new NotFoundException(
          `Fixture not found (fixtureId=${entry.fixtureId ?? '—'} apiId=${entry.apiId ?? '—'})`,
        );
      }
      const patch: Record<string, unknown> = {
        status: 'FT',
        homeScore,
        awayScore,
        statusElapsed: null,
        syncedAt: new Date(),
      };
      if (
        entry.htHomeScore != null &&
        entry.htAwayScore != null &&
        Number.isFinite(Number(entry.htHomeScore)) &&
        Number.isFinite(Number(entry.htAwayScore))
      ) {
        patch.htHomeScore = Number(entry.htHomeScore);
        patch.htAwayScore = Number(entry.htAwayScore);
      }
      await fixtureRepo.update({ id: fixture.id }, patch);
      this.logger.log(
        `Batch score apply: id=${fixture.id} apiId=${fixture.apiId} ` +
          `${fixture.homeTeamName} vs ${fixture.awayTeamName} → ${homeScore}-${awayScore}`,
      );
      applied.push({ fixtureId: fixture.id, apiId: fixture.apiId, home: homeScore, away: awayScore });
    }

    const settlement = await this.settlementService.runSettlement();
    return {
      message: `Applied ${applied.length} score(s) and ran settlement`,
      applied,
      ...settlement,
    };
  }

  /**
   * Fixtures past kickoff with pending picks but not gradeable (no scores / not FT).
   * These drop out of Admin → Fixtures (upcoming-only list).
   */
  async listStuckSettlementFixtures() {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const rows = await this.dataSource.query(
      `SELECT f.id AS "id", f.api_id AS "apiId", f.home_team_name AS "homeTeamName",
              f.away_team_name AS "awayTeamName", f.league_name AS "leagueName",
              f.status AS "status", f.home_score AS "homeScore", f.away_score AS "awayScore",
              f.ht_home_score AS "htHomeScore", f.ht_away_score AS "htAwayScore",
              f.match_date AS "matchDate",
              COUNT(ap.id)::int AS "pendingPicks"
       FROM fixtures f
       JOIN accumulator_picks ap ON ap.fixture_id = f.id AND ap.result = 'pending'
       WHERE f.match_date < $1
         AND (f.home_score IS NULL OR f.away_score IS NULL OR f.status NOT IN ('FT', 'AET', 'PEN'))
       GROUP BY f.id, f.api_id, f.home_team_name, f.away_team_name, f.league_name, f.status,
                f.home_score, f.away_score, f.ht_home_score, f.ht_away_score, f.match_date
       ORDER BY f.match_date ASC
       LIMIT 50`,
      [twoHoursAgo],
    );
    return { fixtures: rows ?? [], cutoff: twoHoursAgo.toISOString() };
  }

  /**
   * List sport events for admin Multi-Sport page. Includes past and future events (any status)
   * so admins can manually settle events the Odds API no longer returns (>3 days old).
   */
  async getSportEventsForAdmin(sport: string, days: number = 14) {
    const now = new Date();
    const from = new Date(now);
    from.setDate(from.getDate() - days);
    const to = new Date(now);
    to.setDate(to.getDate() + days);

    const events = await this.sportEventRepo.find({
      where: {
        sport,
        eventDate: Between(from, to),
      },
      select: ['id', 'sport', 'homeTeam', 'awayTeam', 'leagueName', 'eventDate', 'status', 'homeScore', 'awayScore'],
      order: { eventDate: 'DESC' },
      take: 300,
    });
    return { events };
  }

  async getTipsterRequests() {
    return this.tipsterRequestRepo.find({
      where: { status: 'pending' },
      relations: ['user'],
      order: { createdAt: 'DESC' },
    });
  }

  /** Legacy: Tipsters are auto-approved. Use only for manual override. */
  async approveTipsterRequest(userId: number, adminId: number) {
    const req = await this.tipsterRequestRepo.findOne({ where: { userId, status: 'pending' } });
    if (!req) return null;
    req.status = 'approved';
    req.reviewedBy = adminId;
    req.reviewedAt = new Date();
    await this.tipsterRequestRepo.save(req);
    const user = await this.usersRepo.findOne({ where: { id: userId } });
    if (user) {
      user.role = UserRole.TIPSTER;
      await this.usersRepo.save(user);
    }
    await this.notificationsService.create({
      userId,
      type: 'tipster_approved',
      title: 'Tipster Approved',
      message:
        'Your tipster account is active. You can create and sell picks. Selling paid picks requires meeting the platform minimum ROI — check your dashboard for your stats.',
      link: '/create-pick',
      icon: 'check',
      sendEmail: true,
    }).catch(() => { });
    return { ok: true };
  }

  async getContentPages() {
    return this.contentService.getAll();
  }

  async getAuditLog(limit = 100, filters?: { adminId?: number; action?: string }) {
    return this.auditService.getRecent(limit, filters);
  }

  async updateContentPage(adminId: number, slug: string, data: { title?: string; content?: string; metaDescription?: string }) {
    const page = await this.contentService.update(slug, data);
    await this.auditService.log(adminId, 'content_page_update', 'content_page', slug, {
      slug,
      fieldsUpdated: Object.keys(data).filter((k) => data[k as keyof typeof data] !== undefined),
    });
    return page;
  }

  async getSmtpSettings() {
    let s = await this.smtpRepo.findOne({ where: { id: 1 } });
    if (!s) {
      s = this.smtpRepo.create({
        host: 'smtp.resend.com',
        port: 465,
        username: 'resend',
        encryption: 'SSL',
        fromEmail: 'noreply@betrollover.com',
        fromName: 'BetRollover',
      });
      await this.smtpRepo.save(s);
    }
    return {
      host: s.host,
      port: s.port,
      username: s.username,
      password: s.password ? '********' : '',
      encryption: s.encryption,
      fromEmail: s.fromEmail,
      fromName: s.fromName,
      adminNotificationEmail: s.adminNotificationEmail ?? '',
    };
  }

  async updateSmtpSettings(data: {
    host?: string;
    port?: number;
    username?: string;
    password?: string;
    encryption?: string;
    fromEmail?: string;
    fromName?: string;
    adminNotificationEmail?: string | null;
  }) {
    let s = await this.smtpRepo.findOne({ where: { id: 1 } });
    if (!s) {
      s = this.smtpRepo.create({
        host: 'smtp.resend.com',
        port: 465,
        username: 'resend',
        encryption: 'SSL',
        fromEmail: 'noreply@betrollover.com',
        fromName: 'BetRollover',
      });
      await this.smtpRepo.save(s);
    }
    if (data.host !== undefined) s.host = data.host;
    if (data.port !== undefined) s.port = data.port;
    if (data.username !== undefined) s.username = data.username;
    if (data.password !== undefined && data.password !== '' && data.password !== '********') s.password = data.password;
    if (data.encryption !== undefined) s.encryption = data.encryption;
    if (data.fromEmail !== undefined) s.fromEmail = data.fromEmail;
    if (data.fromName !== undefined) s.fromName = data.fromName;
    if (data.adminNotificationEmail !== undefined) {
      const t = typeof data.adminNotificationEmail === 'string' ? data.adminNotificationEmail.trim() : '';
      s.adminNotificationEmail = t || null;
    }
    await this.smtpRepo.save(s);
    return this.getSmtpSettings();
  }

  async getPaystackSettings() {
    let s = await this.paystackSettingsRepo.findOne({ where: { id: 1 } });
    if (!s) {
      s = this.paystackSettingsRepo.create({ mode: 'live', transfersEnabled: false });
      await this.paystackSettingsRepo.save(s);
    }
    const picked = pickPaystackSecret({
      dbKey: s.secretKey,
      envKey: process.env.PAYSTACK_SECRET_KEY,
      mode: s.mode,
    });
    return {
      secretKey: s.secretKey ? '********' : '',
      publicKey: s.publicKey ? '********' : '',
      mode: s.mode || 'live',
      configured: picked.kind !== 'invalid',
      keyKind: picked.kind,
      keySource: picked.source,
      transfersEnabled: s.transfersEnabled === true,
    };
  }

  async updatePaystackSettings(data: {
    secretKey?: string;
    publicKey?: string;
    mode?: string;
    transfersEnabled?: boolean;
    clearSecretKey?: boolean;
  }) {
    let s = await this.paystackSettingsRepo.findOne({ where: { id: 1 } });
    if (!s) {
      s = this.paystackSettingsRepo.create({ mode: 'live', transfersEnabled: false });
      await this.paystackSettingsRepo.save(s);
    }
    if (data.clearSecretKey === true) {
      s.secretKey = null;
    } else if (data.secretKey !== undefined && data.secretKey !== '' && data.secretKey !== '********') {
      const classified = classifyPaystackSecret(data.secretKey);
      if (classified.kind === 'invalid') {
        throw new BadRequestException(
          'Paystack secret must be a full sk_live_ or sk_test_ key from the dashboard, not a placeholder.',
        );
      }
      s.secretKey = classified.key;
    }
    if (data.publicKey !== undefined && data.publicKey !== '' && data.publicKey !== '********') {
      s.publicKey = data.publicKey.trim();
    }
    if (data.mode !== undefined) s.mode = data.mode;
    if (data.transfersEnabled !== undefined) s.transfersEnabled = data.transfersEnabled;
    await this.paystackSettingsRepo.save(s);
    return this.getPaystackSettings();
  }

  async sendTestEmail(to: string) {
    return this.emailService.send({
      to,
      subject: 'BetRollover - Test Email',
      text: 'This is a test email from BetRollover. Your SMTP configuration is working correctly.',
    });
  }

  /** Legacy: Use only for manual revoke of tipster status. */
  async rejectTipsterRequest(userId: number, adminId: number) {
    const req = await this.tipsterRequestRepo.findOne({ where: { userId, status: 'pending' } });
    if (!req) return null;
    req.status = 'rejected';
    req.reviewedBy = adminId;
    req.reviewedAt = new Date();
    await this.tipsterRequestRepo.save(req);
    await this.notificationsService.create({
      userId,
      type: 'tipster_rejected',
      title: 'Tipster Status Update',
      message:
        'Your tipster access was not granted in this review. Tipster eligibility follows platform rules and ROI requirements. Contact support if you need help.',
      link: '/dashboard',
      icon: 'x',
      sendEmail: true,
    }).catch(() => { });
    return { ok: true };
  }

  // Notifications Management
  async getAllNotifications(params: {
    userId?: number;
    limit?: number;
    page?: number;
    audience?: 'followers' | 'subscribers';
    deliveryMode?: 'teaser' | 'detailed_card';
    type?: string;
  }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, params.limit ?? 50);
    const skip = (page - 1) * limit;
    const qb = this.notificationRepo.createQueryBuilder('n').orderBy('n.createdAt', 'DESC');
    if (params.userId) qb.andWhere('n.userId = :userId', { userId: params.userId });
    if (params.type) qb.andWhere('n.type = :type', { type: params.type });
    if (params.audience) {
      qb.andWhere(`n.metadata ->> 'audience' = :audience`, { audience: params.audience });
    }
    if (params.deliveryMode) {
      qb.andWhere(`n.metadata ->> 'deliveryMode' = :deliveryMode`, { deliveryMode: params.deliveryMode });
    }
    const [items, total] = await qb.skip(skip).take(limit).getManyAndCount();
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  /** Focused audit endpoint for coupon notification routing verification. */
  async getNotificationDeliveryAudit(params?: {
    limit?: number;
    audience?: 'followers' | 'subscribers';
    deliveryMode?: 'teaser' | 'detailed_card';
  }) {
    const limit = Math.min(200, Math.max(params?.limit ?? 100, 1));
    const qb = this.notificationRepo
      .createQueryBuilder('n')
      .select([
        'n.id AS id',
        'n.userId AS "userId"',
        'n.type AS type',
        'n.title AS title',
        'n.link AS link',
        'n.createdAt AS "createdAt"',
        `n.metadata ->> 'audience' AS audience`,
        `n.metadata ->> 'deliveryMode' AS "deliveryMode"`,
        `n.metadata ->> 'tipsterName' AS "tipsterName"`,
        `n.metadata ->> 'pickTitle' AS "pickTitle"`,
      ])
      .where(`(n.metadata ->> 'audience') IS NOT NULL`)
      .orderBy('n.createdAt', 'DESC')
      .limit(limit);

    if (params?.audience) {
      qb.andWhere(`n.metadata ->> 'audience' = :audience`, { audience: params.audience });
    }
    if (params?.deliveryMode) {
      qb.andWhere(`n.metadata ->> 'deliveryMode' = :deliveryMode`, { deliveryMode: params.deliveryMode });
    }

    const items = await qb.getRawMany();
    const summaryRows = await this.notificationRepo
      .createQueryBuilder('n')
      .select(`n.metadata ->> 'audience'`, 'audience')
      .addSelect(`n.metadata ->> 'deliveryMode'`, 'deliveryMode')
      .addSelect('COUNT(*)::int', 'count')
      .where(`(n.metadata ->> 'audience') IS NOT NULL`)
      .groupBy(`n.metadata ->> 'audience'`)
      .addGroupBy(`n.metadata ->> 'deliveryMode'`)
      .orderBy('count', 'DESC')
      .getRawMany();

    return { items, summary: summaryRows };
  }

  async deleteNotification(id: number) {
    await this.notificationRepo.delete(id);
    return { ok: true };
  }

  // Purchases Management
  async getAllPurchases(params: { userId?: number; accumulatorId?: number; limit?: number; page?: number }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, params.limit ?? 50);
    const skip = (page - 1) * limit;
    const qb = this.purchasedRepo.createQueryBuilder('p').orderBy('p.purchasedAt', 'DESC');
    if (params.userId) qb.andWhere('p.userId = :userId', { userId: params.userId });
    if (params.accumulatorId) qb.andWhere('p.accumulatorId = :accumulatorId', { accumulatorId: params.accumulatorId });
    const [rows, total] = await qb.skip(skip).take(limit).getManyAndCount();

    if (rows.length === 0) {
      return { items: [], total, page, limit, totalPages: Math.ceil(total / limit) };
    }

    const buyerIds = [...new Set(rows.map((r) => r.userId))];
    const accIds = [...new Set(rows.map((r) => r.accumulatorId))];
    const tickets =
      accIds.length > 0
        ? await this.ticketRepo.find({
            where: { id: In(accIds) },
            select: ['id', 'userId', 'title'],
          })
        : [];
    const tipsterUserIds = [...new Set(tickets.map((t) => t.userId))];
    const allUserIds = [...new Set([...buyerIds, ...tipsterUserIds])];
    const users =
      allUserIds.length > 0
        ? await this.usersRepo.find({
            where: { id: In(allUserIds) },
            select: ['id', 'displayName', 'username', 'email'],
          })
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));
    const ticketMap = new Map(tickets.map((t) => [t.id, t]));

    const items = rows.map((p) => {
      const ticket = ticketMap.get(p.accumulatorId);
      const tipsterUserId = ticket?.userId;
      const buyer = userMap.get(p.userId);
      const tipster = tipsterUserId != null ? userMap.get(tipsterUserId) : undefined;
      return {
        ...p,
        buyerDisplayName: buyer?.displayName ?? null,
        buyerUsername: buyer?.username ?? null,
        buyerEmail: buyer?.email ?? null,
        tipsterDisplayName: tipster?.displayName ?? null,
        tipsterUsername: tipster?.username ?? null,
        tipsterUserId: tipsterUserId ?? null,
        pickTitle: ticket?.title ?? null,
      };
    });

    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  // Deposits Management
  async getAllDeposits(params: { userId?: number; status?: string; limit?: number; page?: number }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, params.limit ?? 50);
    const skip = (page - 1) * limit;
    const qb = this.depositRepo.createQueryBuilder('d').orderBy('d.createdAt', 'DESC');
    if (params.userId) qb.andWhere('d.userId = :userId', { userId: params.userId });
    if (params.status) qb.andWhere('d.status = :status', { status: params.status });
    const [items, total] = await qb.skip(skip).take(limit).getManyAndCount();
    if (items.length === 0) {
      return { items: [], total, page, limit, totalPages: Math.ceil(total / limit) || 1 };
    }
    const userIds = [...new Set(items.map((d) => d.userId))];
    const users =
      userIds.length > 0
        ? await this.usersRepo.find({
            where: { id: In(userIds) },
            select: ['id', 'displayName', 'username', 'email'],
          })
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));
    const enriched = items.map((d) => {
      const u = userMap.get(d.userId);
      return {
        ...d,
        userDisplayName: u?.displayName ?? null,
        userUsername: u?.username ?? null,
        userEmail: u?.email ?? null,
      };
    });
    return { items: enriched, total, page, limit, totalPages: Math.ceil(total / limit) || 1 };
  }

  async updateDepositStatus(id: number, status: string) {
    const allowed = new Set(['pending', 'completed', 'failed', 'cancelled']);
    if (!allowed.has(status)) {
      throw new BadRequestException('Invalid status. Use pending, completed, failed, or cancelled.');
    }

    return this.dataSource.transaction(async (manager) => {
      const depositRepo = manager.getRepository(DepositRequest);
      const txRepo = manager.getRepository(WalletTransaction);
      const deposit = await depositRepo
        .createQueryBuilder('deposit')
        .setLock('pessimistic_write')
        .where('deposit.id = :id', { id })
        .getOne();
      if (!deposit) return null;

      const previousStatus = deposit.status;
      if (previousStatus === status) return deposit;
      if (['completed', 'failed', 'cancelled'].includes(previousStatus)) {
        throw new BadRequestException('This deposit is already finalized and cannot be changed.');
      }

      if (status === 'completed') {
        const existingTx = await txRepo.findOne({
          where: { userId: deposit.userId, type: 'deposit', reference: deposit.reference },
          select: ['id'],
        });
        if (!existingTx) {
          await this.walletService.credit(
            deposit.userId,
            Number(deposit.amount),
            'deposit',
            deposit.reference,
            'Deposit completed',
            manager,
          );
        }
      }

      deposit.status = status;
      return depositRepo.save(deposit);
    });
  }

  // Withdrawals Management
  async getAllWithdrawals(params: {
    userId?: number;
    status?: string;
    payoutType?: string;
    limit?: number;
    page?: number;
  }) {
    const pageNum = Math.max(1, params.page ?? 1);
    const limitNum = Math.min(100, params.limit ?? 50);
    const skip = (pageNum - 1) * limitNum;
    const qb = this.withdrawalRepo.createQueryBuilder('w').orderBy('w.createdAt', 'DESC');
    if (params.userId) qb.andWhere('w.userId = :userId', { userId: params.userId });
    if (params.status) qb.andWhere('w.status = :status', { status: params.status });
    const payoutType = params.payoutType?.trim();
    if (payoutType && ['mobile_money', 'bank', 'crypto', 'manual'].includes(payoutType)) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM payout_methods pm WHERE pm.id = w.payout_method_id AND pm.type = :payoutType)`,
        { payoutType },
      );
    }
    const [withdrawals, total] = await qb.skip(skip).take(limitNum).getManyAndCount();

    // Load payout methods and users for display (admin manual fulfill)
    const payoutIds = [...new Set(withdrawals.map((w) => w.payoutMethodId))];
    const userIds = [...new Set(withdrawals.map((w) => w.userId))];
    const [payouts, users, wallets] = await Promise.all([
      payoutIds.length ? this.payoutMethodRepo.find({ where: { id: In(payoutIds) } }) : [],
      userIds.length ? this.usersRepo.find({ where: { id: In(userIds) } }) : [],
      userIds.length ? this.walletsRepo.find({ where: { userId: In(userIds) } }) : [],
    ]);
    const payoutMap = new Map(payouts.map((p) => [p.id, p]));
    const userMap = new Map(users.map((u) => [u.id, u]));
    const walletMap = new Map(wallets.map((wal) => [wal.userId, wal]));

    const items = withdrawals.map((w) => {
      const payout = payoutMap.get(w.payoutMethodId);
      const u = userMap.get(w.userId);
      const wallet = walletMap.get(w.userId);
      return {
        ...w,
        user: u
          ? {
            id: u.id,
            displayName: u.displayName,
            email: u.email,
            role: u.role,
            /** Current wallet balance (withdrawal amount already debited while request is open) */
            walletBalance: wallet != null ? Number(wallet.balance) : 0,
            walletCurrency: wallet?.currency ?? 'GHS',
          }
          : null,
        payoutMethod: payout
          ? {
            type: payout.type,
            displayName: payout.displayName,
            accountMasked: payout.accountMasked,
            country: payout.country,
            currency: payout.currency,
            manualDetails: payout.manualDetails,
            provider: payout.provider,
            bankCode: payout.bankCode,
            /** Paystack recipient code / manual reference — admin-only for fulfillment */
            recipientCode: payout.recipientCode,
          }
          : null,
      };
    });

    return { items, total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) };
  }

  async updateWithdrawalStatus(
    adminId: number,
    id: number,
    status: string,
    failureReason?: string,
    externalTxHash?: string,
  ) {
    const allowed = new Set(['completed', 'failed', 'cancelled', 'rejected']);
    if (!allowed.has(status)) {
      throw new BadRequestException('Invalid status. Use completed, failed, rejected, or cancelled.');
    }

    const { withdrawal, payout } = await this.dataSource.transaction(async (manager) => {
      const withdrawalRepo = manager.getRepository(WithdrawalRequest);
      const locked = await withdrawalRepo
        .createQueryBuilder('withdrawal')
        .setLock('pessimistic_write')
        .where('withdrawal.id = :id', { id })
        .getOne();
      if (!locked) throw new NotFoundException('Withdrawal not found');
      const terminal = new Set(['completed', 'failed', 'cancelled', 'rejected']);
      if (terminal.has(locked.status)) {
        throw new BadRequestException('This withdrawal is already finalized and cannot be changed.');
      }

      if (failureReason) locked.failureReason = failureReason;
      if (status === 'completed') {
        const hash = normalizeExternalTxHash(externalTxHash);
        if (externalTxHash?.trim() && !hash) {
          throw new BadRequestException('Enter a valid transfer / transaction id (8–128 letters or numbers, no spaces).');
        }
        if (hash) locked.externalTxHash = hash;
      }
      locked.status = status;
      const saved = await withdrawalRepo.save(locked);

      if (status === 'failed' || status === 'rejected' || status === 'cancelled') {
        const txRepo = manager.getRepository(WalletTransaction);
        const refundReference = saved.reference || undefined;
        const existingRefund = await txRepo.findOne({
          where: { userId: saved.userId, type: 'refund', reference: refundReference },
          select: ['id'],
        });
        if (!existingRefund) {
          await this.walletService.credit(
            saved.userId,
            Number(saved.amount),
            'refund',
            saved.reference || undefined,
            'Withdrawal refunded',
            manager,
          );
        }
      }

      const payoutMethod = await manager.getRepository(PayoutMethod).findOne({ where: { id: saved.payoutMethodId } });
      return { withdrawal: saved, payout: payoutMethod };
    });

    if (status === 'failed' || status === 'rejected' || status === 'cancelled') {
      let title: string;
      let verb: string;
      let notifType: 'withdrawal_failed' | 'withdrawal_rejected';
      if (status === 'cancelled') {
        title = 'Withdrawal Cancelled';
        verb = 'was cancelled';
        notifType = 'withdrawal_failed';
      } else if (status === 'rejected') {
        title = 'Withdrawal rejected';
        verb = 'was rejected';
        notifType = 'withdrawal_rejected';
      } else {
        title = 'Withdrawal failed';
        verb = 'could not be completed';
        notifType = 'withdrawal_failed';
      }
      await this.notificationsService.create({
        userId: withdrawal.userId,
        type: notifType,
        title,
        message: `Your withdrawal of ${withdrawal.currency || 'GHS'} ${Number(withdrawal.amount).toFixed(2)} ${verb}. A refund has been credited to your wallet.${failureReason ? ` Reason: ${failureReason}` : ''}`,
        link: '/wallet',
        icon: 'alert',
        sendEmail: true,
        alwaysSendEmail: true,
        metadata: { amount: Number(withdrawal.amount).toFixed(2), reason: failureReason ?? '' },
      }).catch(() => {});
    } else if (status === 'completed') {
      let sentTo = payout?.displayName || 'your payout method';
      if (payout?.type === 'crypto' && payout.manualDetails) {
        try {
          const d = JSON.parse(payout.manualDetails) as { cryptoCurrency?: string; network?: string };
          if (d.cryptoCurrency && d.network) {
            sentTo = `your ${d.cryptoCurrency} (${d.network}) wallet`;
          }
        } catch {
          /* keep displayName */
        }
      }
      const hashNote = withdrawal.externalTxHash ? ` Transfer id: ${withdrawal.externalTxHash}.` : '';
      await this.notificationsService.create({
        userId: withdrawal.userId,
        type: 'withdrawal_done',
        title: 'Withdrawal Completed',
        message: `Your withdrawal of ${withdrawal.currency || 'GHS'} ${Number(withdrawal.amount).toFixed(2)} has been processed and sent to ${sentTo}.${hashNote}`,
        link: '/wallet',
        icon: 'wallet',
        sendEmail: true,
        alwaysSendEmail: true,
        metadata: { amount: Number(withdrawal.amount).toFixed(2) },
      }).catch(() => {});
    }
    await this.auditService.log(adminId, 'withdrawal_status_change', 'withdrawal', id, {
      status,
      amount: Number(withdrawal.amount),
      userId: withdrawal.userId,
      failureReason: failureReason ?? null,
      externalTxHash: withdrawal.externalTxHash ?? null,
    });
    return withdrawal;
  }

  // Payout Methods Management
  async getAllPayoutMethods(params: { userId?: number; limit?: number }) {
    const limit = Math.min(100, params.limit ?? 50);
    const qb = this.payoutMethodRepo.createQueryBuilder('p').orderBy('p.createdAt', 'DESC');
    if (params.userId) qb.andWhere('p.userId = :userId', { userId: params.userId });
    return qb.take(limit).getMany();
  }

  // Pick Management
  async updatePickStatus(id: number, status: string) {
    const ticket = await this.ticketRepo.findOne({ where: { id } });
    if (!ticket) return null;
    ticket.status = status;
    await this.ticketRepo.save(ticket);
    return ticket;
  }

  /**
   * Refunds escrow, removes linked AI prediction rows, deletes accumulator (CASCADE).
   * Does not recalc tipster stats or leaderboard — use for batch deletes.
   */
  private async deletePickDataOnly(id: number): Promise<{ sellerId: number; refundedCount: number }> {
    const ticket = await this.ticketRepo.findOne({
      where: { id },
      select: ['id', 'userId', 'title', 'result'],
    });
    if (!ticket) throw new NotFoundException('Pick not found');

    const accumulatorId = id;
    const sellerId = ticket.userId;

    const heldFunds = await this.escrowRepo.find({
      where: { pickId: accumulatorId, status: 'held' },
    });

    const processedUsers = new Set<number>();
    for (const f of heldFunds) {
      if (!processedUsers.has(f.userId)) {
        const gross = Number(f.amount);
        await this.walletService.credit(
          f.userId,
          gross,
          'refund',
          `pick-${accumulatorId}-admin-delete`,
          `Refund: pick deleted by admin (Pick #${accumulatorId})`,
        );
        await this.notificationsService.create({
          userId: f.userId,
          type: 'settlement',
          title: 'Pick Refunded',
          message: `A pick you purchased was removed by admin. GHS ${gross.toFixed(2)} has been refunded to your wallet.`,
          link: '/my-purchases',
          icon: 'refund',
          sendEmail: true,
          metadata: { pickId: String(accumulatorId), amount: gross.toFixed(2) },
        }).catch(() => {});
        processedUsers.add(f.userId);
      }
      f.status = 'refunded';
      await this.escrowRepo.save(f);
    }

    const listing = await this.marketplaceRepo.findOne({
      where: { accumulatorId },
      select: ['predictionId'],
    });
    if (listing?.predictionId) {
      await this.predictionFixtureRepo.delete({ predictionId: listing.predictionId });
      await this.predictionRepo.delete(listing.predictionId);
      this.logger.log(`Deleted AI prediction ${listing.predictionId} for pick ${accumulatorId}`);
    }

    await this.ticketRepo.delete(accumulatorId);

    this.logger.log(`Admin deleted pick ${accumulatorId} (tipster ${sellerId}). Refunded buyers: ${processedUsers.size}`);

    return { sellerId, refundedCount: processedUsers.size };
  }

  /**
   * Admin-only: Complete pick deletion with escrow refund, AI prediction cleanup,
   * and tipster stats recalculation. Safe for live system.
   */
  async deletePick(id: number): Promise<{ ok: boolean; refundedCount?: number; tipsterStatsRecalculated?: boolean }> {
    const { sellerId, refundedCount } = await this.deletePickDataOnly(id);

    const tipsterStatsRecalculated = await this.tipstersApiService.recalculateAndPersistTipsterStats(sellerId);

    await this.resultTrackerService.updateLeaderboardNow().catch((err) => {
      this.logger.warn(`Leaderboard update after pick delete failed: ${err?.message}`);
    });

    return {
      ok: true,
      refundedCount,
      tipsterStatsRecalculated,
    };
  }

  /** Admin: delete up to 50 picks in one request; one stats recalc per affected seller, one leaderboard update. */
  async bulkDeletePicks(ids: number[]): Promise<{
    ok: boolean;
    deleted: number;
    refundedBuyersTotal: number;
    failed: { id: number; error: string }[];
    tipsterIdsRecalculated: number[];
  }> {
    const unique = [...new Set(ids.map((n) => Math.floor(Number(n))))].filter((n) => Number.isFinite(n) && n > 0);
    const capped = unique.slice(0, 50);
    if (capped.length === 0) {
      return { ok: true, deleted: 0, refundedBuyersTotal: 0, failed: [], tipsterIdsRecalculated: [] };
    }

    const sellers = new Set<number>();
    let refundedBuyersTotal = 0;
    const failed: { id: number; error: string }[] = [];
    let deleted = 0;

    for (const id of capped) {
      try {
        const r = await this.deletePickDataOnly(id);
        sellers.add(r.sellerId);
        refundedBuyersTotal += r.refundedCount;
        deleted++;
      } catch (e: unknown) {
        const msg =
          e instanceof NotFoundException
            ? 'Pick not found'
            : e instanceof Error
              ? e.message
              : 'Delete failed';
        failed.push({ id, error: msg });
      }
    }

    for (const sellerId of sellers) {
      await this.tipstersApiService.recalculateAndPersistTipsterStats(sellerId);
    }
    await this.resultTrackerService.updateLeaderboardNow().catch((err) => {
      this.logger.warn(`Leaderboard update after bulk pick delete failed: ${err?.message}`);
    });

    return {
      ok: failed.length === 0,
      deleted,
      refundedBuyersTotal,
      failed,
      tipsterIdsRecalculated: [...sellers],
    };
  }

  // Marketplace Management
  async updateMarketplaceListing(accumulatorId: number, data: { price?: number; status?: string; maxPurchases?: number }) {
    const listing = await this.marketplaceRepo.findOne({ where: { accumulatorId } });
    if (!listing) return null;
    if (data.price !== undefined) listing.price = data.price;
    if (data.status !== undefined) listing.status = data.status;
    if (data.maxPurchases !== undefined) listing.maxPurchases = data.maxPurchases;
    await this.marketplaceRepo.save(listing);
    return listing;
  }

  async removeMarketplaceListing(accumulatorId: number) {
    const listing = await this.marketplaceRepo.findOne({ where: { accumulatorId } });
    if (!listing) return null;
    listing.status = 'removed';
    await this.marketplaceRepo.save(listing);
    return listing;
  }

  // Escrow Management
  async updateEscrowStatus(id: number, status: string) {
    const escrow = await this.escrowRepo.findOne({ where: { id } });
    if (!escrow) return null;
    escrow.status = status;
    await this.escrowRepo.save(escrow);
    return escrow;
  }

  // Wallet Management
  async adjustWalletBalance(userId: number, amount: number, reason: string) {
    if (amount === 0) {
      const wallet = await this.walletsRepo.findOne({ where: { userId } });
      if (!wallet) throw new BadRequestException('Wallet not found');
      return wallet;
    }
    const ref = `admin-adjust-${Date.now()}-${userId}`;
    if (amount > 0) {
      await this.walletService.credit(userId, amount, 'credit', ref, reason);
    } else {
      await this.walletService.debit(userId, Math.abs(amount), 'adjustment', ref, reason);
    }
    const wallet = await this.walletsRepo.findOne({ where: { userId } });
    if (!wallet) throw new BadRequestException('Wallet not found');
    return wallet;
  }

  async freezeWallet(userId: number, freeze: boolean) {
    const wallet = await this.walletsRepo.findOne({ where: { userId } });
    if (!wallet) throw new BadRequestException('Wallet not found');
    wallet.status = freeze ? 'frozen' : 'active';
    await this.walletsRepo.save(wallet);
    return wallet;
  }

  /** Admin impersonation - allows admin to login as any user. JWT payload matches auth login (sub, email) so token is valid for JwtStrategy. */
  async impersonateUser(userId: number, adminId: number) {
    const logger = new Logger(AdminService.name);
    try {
      const user = await this.usersRepo.findOne({ where: { id: userId } });
      if (!user) throw new NotFoundException('User not found');

      // Use AuthService so token matches login flow exactly (same JWT config, verifiable by JwtStrategy)
      const token = this.authService.createTokenForUser(user);

      // Log the impersonation action after success; never let audit failure affect the response
      try {
        await this.dataSource.query(
          `INSERT INTO admin_actions (action_type, entity_type, entity_id, admin_user, notes) 
           VALUES ($1, $2, $3, $4, $5)`,
          ['impersonate', 'user', userId, String(adminId), `Impersonated user ${user.email || user.username}`]
        );
      } catch {
        // admin_actions table may not exist yet
      }

      return {
        token,
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          displayName: user.displayName,
          role: user.role,
        },
      };
    } catch (err: any) {
      if (err instanceof BadRequestException || err instanceof NotFoundException) throw err;
      logger.error(`Impersonation failed for user ${userId}: ${err?.message || err}`);
      throw new InternalServerErrorException('Impersonation failed. Please try again or check server logs.');
    }
  }
}
