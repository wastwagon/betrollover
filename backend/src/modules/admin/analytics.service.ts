import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { User, UserRole } from '../users/entities/user.entity';
import { AccumulatorTicket } from '../accumulators/entities/accumulator-ticket.entity';
import { UserPurchasedPick } from '../accumulators/entities/user-purchased-pick.entity';
import { PickMarketplace } from '../accumulators/entities/pick-marketplace.entity';
import { PickReaction } from '../accumulators/entities/pick-reaction.entity';
import { VisitorSession } from './entities/visitor-session.entity';
import { WalletTransaction } from '../wallet/entities/wallet-transaction.entity';
import { DepositRequest } from '../wallet/entities/deposit-request.entity';
import { WithdrawalRequest } from '../wallet/entities/withdrawal-request.entity';
import { Notification } from '../notifications/entities/notification.entity';
import { Tipster } from '../predictions/entities/tipster.entity';
import { Prediction } from '../predictions/entities/prediction.entity';
import { AnalyticsDaily } from './entities/analytics-daily.entity';
import { AccaGeneratorRun } from '../acca-generator/entities/acca-generator-run.entity';
import { classifyTrafficSource, TRAFFIC_SOURCES, type TrafficSource } from './traffic-source';

const UNIQUE_DEVICE_SQL = `COALESCE(NULLIF(device_id, ''), session_id)`;

@Injectable()
export class AnalyticsService {
  constructor(
    @InjectRepository(User)
    private usersRepo: Repository<User>,
    @InjectRepository(AccumulatorTicket)
    private ticketsRepo: Repository<AccumulatorTicket>,
    @InjectRepository(UserPurchasedPick)
    private purchasesRepo: Repository<UserPurchasedPick>,
    @InjectRepository(PickMarketplace)
    private marketplaceRepo: Repository<PickMarketplace>,
    @InjectRepository(PickReaction)
    private reactionRepo: Repository<PickReaction>,
    @InjectRepository(VisitorSession)
    private visitorRepo: Repository<VisitorSession>,
    @InjectRepository(WalletTransaction)
    private txRepo: Repository<WalletTransaction>,
    @InjectRepository(DepositRequest)
    private depositsRepo: Repository<DepositRequest>,
    @InjectRepository(WithdrawalRequest)
    private withdrawalsRepo: Repository<WithdrawalRequest>,
    @InjectRepository(Notification)
    private notificationsRepo: Repository<Notification>,
    @InjectRepository(Tipster)
    private tipsterRepo: Repository<Tipster>,
    @InjectRepository(Prediction)
    private predictionRepo: Repository<Prediction>,
    @InjectRepository(AnalyticsDaily)
    private analyticsDailyRepo: Repository<AnalyticsDaily>,
    @InjectRepository(AccaGeneratorRun)
    private accaRunRepo: Repository<AccaGeneratorRun>,
  ) {}

  /** Fire-and-forget: increment errors count for today. Call from exception filter on 5xx. */
  incrementErrorsToday(): void {
    const today = new Date().toISOString().slice(0, 10);
    this.analyticsDailyRepo.manager
      .query(
        `INSERT INTO analytics_daily (date, errors_count) VALUES ($1, 1)
         ON CONFLICT (date) DO UPDATE SET errors_count = analytics_daily.errors_count + 1`,
        [today],
      )
      .catch(() => {});
  }

  // Time-based analytics
  async getTimeSeriesData(startDate: Date, endDate: Date, interval: 'day' | 'week' | 'month' = 'day') {
    const format = interval === 'day' ? 'YYYY-MM-DD' : interval === 'week' ? 'YYYY-"W"WW' : 'YYYY-MM';
    
    const [users, picks, purchases, revenue, deposits, withdrawals] = await Promise.all([
      this.usersRepo
        .createQueryBuilder('u')
        .select(`TO_CHAR(u.createdAt, '${format}')`, 'date')
        .addSelect('COUNT(*)', 'count')
        .where('u.createdAt >= :startDate', { startDate })
        .andWhere('u.createdAt <= :endDate', { endDate })
        .andWhere('u.role != :role', { role: UserRole.ADMIN })
        .groupBy(`TO_CHAR(u.createdAt, '${format}')`)
        .orderBy('date', 'ASC')
        .getRawMany(),
      
      (async () => {
        const [ticketRows, predRows] = await Promise.all([
          this.ticketsRepo
            .createQueryBuilder('t')
            .select(`TO_CHAR(t.createdAt, '${format}')`, 'date')
            .addSelect('COUNT(*)', 'count')
            .where('t.createdAt >= :startDate', { startDate })
            .andWhere('t.createdAt <= :endDate', { endDate })
            .groupBy(`TO_CHAR(t.createdAt, '${format}')`)
            .orderBy('date', 'ASC')
            .getRawMany(),
          this.predictionRepo
            .createQueryBuilder('p')
            .select(`TO_CHAR(p.createdAt, '${format}')`, 'date')
            .addSelect('COUNT(*)', 'count')
            .where('p.createdAt >= :startDate', { startDate })
            .andWhere('p.createdAt <= :endDate', { endDate })
            .groupBy(`TO_CHAR(p.createdAt, '${format}')`)
            .orderBy('date', 'ASC')
            .getRawMany(),
        ]);
        const dateMap = new Map<string, number>();
        for (const r of ticketRows) dateMap.set(r.date, (dateMap.get(r.date) || 0) + parseInt(r.count, 10));
        for (const r of predRows) dateMap.set(r.date, (dateMap.get(r.date) || 0) + parseInt(r.count, 10));
        return Array.from(dateMap.entries()).map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
      })(),
      
      this.purchasesRepo
        .createQueryBuilder('p')
        .select(`TO_CHAR(p.purchasedAt, '${format}')`, 'date')
        .addSelect('COUNT(*)', 'count')
        .where('p.purchasedAt >= :startDate', { startDate })
        .andWhere('p.purchasedAt <= :endDate', { endDate })
        .groupBy(`TO_CHAR(p.purchasedAt, '${format}')`)
        .orderBy('date', 'ASC')
        .getRawMany(),
      
      this.purchasesRepo
        .createQueryBuilder('p')
        .select(`TO_CHAR(p.purchasedAt, '${format}')`, 'date')
        .addSelect('SUM(p.purchasePrice)', 'revenue')
        .where('p.purchasedAt >= :startDate', { startDate })
        .andWhere('p.purchasedAt <= :endDate', { endDate })
        .groupBy(`TO_CHAR(p.purchasedAt, '${format}')`)
        .orderBy('date', 'ASC')
        .getRawMany(),
      
      this.depositsRepo
        .createQueryBuilder('d')
        .select(`TO_CHAR(d.createdAt, '${format}')`, 'date')
        .addSelect('SUM(d.amount)', 'amount')
        .addSelect('COUNT(*)', 'count')
        .where('d.createdAt >= :startDate', { startDate })
        .andWhere('d.createdAt <= :endDate', { endDate })
        .andWhere('d.status = :status', { status: 'completed' })
        .groupBy(`TO_CHAR(d.createdAt, '${format}')`)
        .orderBy('date', 'ASC')
        .getRawMany(),
      
      this.withdrawalsRepo
        .createQueryBuilder('w')
        .select(`TO_CHAR(w.createdAt, '${format}')`, 'date')
        .addSelect('SUM(w.amount)', 'amount')
        .addSelect('COUNT(*)', 'count')
        .where('w.createdAt >= :startDate', { startDate })
        .andWhere('w.createdAt <= :endDate', { endDate })
        .andWhere('w.status = :status', { status: 'completed' })
        .groupBy(`TO_CHAR(w.createdAt, '${format}')`)
        .orderBy('date', 'ASC')
        .getRawMany(),
    ]);

    return {
      users: users.map((r) => ({ date: r.date, value: parseInt(r.count, 10) })),
      picks: picks as { date: string; value: number }[],
      purchases: purchases.map((r) => ({ date: r.date, value: parseInt(r.count, 10) })),
      revenue: revenue.map((r) => ({ date: r.date, value: parseFloat(r.revenue || '0') })),
      deposits: deposits.map((r) => ({ date: r.date, amount: parseFloat(r.amount || '0'), count: parseInt(r.count, 10) })),
      withdrawals: withdrawals.map((r) => ({ date: r.date, amount: parseFloat(r.amount || '0'), count: parseInt(r.count, 10) })),
    };
  }

  /**
   * Conversion funnel - user-centric metrics with correct % from previous step.
   * Each step shows unique users; rates are conversion from previous step (capped at 100%).
   */
  async getConversionFunnel() {
    const [
      totalUsers,
      registeredCount,
      contentCreatorsCount,
      sellersCount,
      buyersCount,
      totalPicks,
      totalListings,
      totalPurchases,
      uniqueVisitorsFromTracking,
      uniqueSessionsFromTracking,
    ] = await Promise.all([
      this.usersRepo.count(),
      this.usersRepo.count({ where: [{ role: UserRole.USER }, { role: UserRole.TIPSTER }] }),
      this.ticketsRepo
        .createQueryBuilder('t')
        .select('COUNT(DISTINCT t.userId)', 'count')
        .getRawOne()
        .then((r) => parseInt(r?.count || '0', 10)),
      this.marketplaceRepo
        .createQueryBuilder('m')
        .select('COUNT(DISTINCT m.sellerId)', 'count')
        .where('m.status = :status', { status: 'active' })
        .getRawOne()
        .then((r) => parseInt(r?.count || '0', 10)),
      this.purchasesRepo
        .createQueryBuilder('p')
        .select('COUNT(DISTINCT p.userId)', 'count')
        .getRawOne()
        .then((r) => parseInt(r?.count || '0', 10)),
      this.ticketsRepo.count(),
      this.marketplaceRepo.count({ where: { status: 'active' } }),
      this.purchasesRepo.count(),
      this.visitorRepo.manager
        .query(
          `SELECT COUNT(DISTINCT ${UNIQUE_DEVICE_SQL})::int as count FROM visitor_sessions`,
        )
        .then((r: { count: number }[]) => parseInt(String(r?.[0]?.count ?? 0), 10)),
      this.visitorRepo
        .createQueryBuilder('v')
        .select('COUNT(DISTINCT v.sessionId)', 'count')
        .getRawOne()
        .then((r) => parseInt(r?.count || '0', 10)),
    ]);

    // Use tracked visitors only - no fallback to total users (keeps analytics realistic)
    const visitors = uniqueVisitorsFromTracking;
    const registered = registeredCount;
    const creators = contentCreatorsCount;
    const sellers = sellersCount;
    const buyers = buyersCount;

    // Each rate = current/previous * 100, capped at 100
    const rate = (curr: number, prev: number) =>
      prev > 0 ? Math.min(100, (curr / prev) * 100) : 0;

    return {
      visitors,
      visitorSessions: uniqueSessionsFromTracking,
      registered,
      contentCreators: creators,
      marketplaceSellers: sellers,
      buyers,
      totalPicks,
      totalListings,
      totalPurchases,
      conversionRates: {
        registration: rate(registered, visitors),
        contentCreator: rate(creators, registered),
        seller: rate(sellers, creators > 0 ? creators : registered),
        buyer: rate(buyers, registered),
      },
    };
  }

  // User behavior analytics
  async getUserBehaviorAnalytics() {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    
    const [
      activeUsers,
      newUsers,
      returningUsers,
      avgPicksPerUser,
      avgPurchasesPerUser,
      topUsers,
    ] = await Promise.all([
      this.usersRepo
        .createQueryBuilder('u')
        .where('u.lastLogin >= :date', { date: thirtyDaysAgo })
        .andWhere('u.role != :role', { role: UserRole.ADMIN })
        .getCount(),
      
      this.usersRepo
        .createQueryBuilder('u')
        .where('u.createdAt >= :date', { date: thirtyDaysAgo })
        .andWhere('u.role != :role', { role: UserRole.ADMIN })
        .getCount(),
      
      this.usersRepo
        .createQueryBuilder('u')
        .where('u.lastLogin >= :date', { date: thirtyDaysAgo })
        .andWhere('u.createdAt < :date', { date: thirtyDaysAgo })
        .andWhere('u.role != :role', { role: UserRole.ADMIN })
        .getCount(),
      
      (async () => {
        const userCount = await this.ticketsRepo
          .createQueryBuilder('t')
          .select('COUNT(DISTINCT t.userId)', 'userCount')
          .getRawOne()
          .then((r) => parseInt(r?.userCount || '0', 10));
        const totalPicks = await this.ticketsRepo.count();
        return userCount > 0 ? totalPicks / userCount : 0;
      })(),
      
      (async () => {
        const userCount = await this.purchasesRepo
          .createQueryBuilder('p')
          .select('COUNT(DISTINCT p.userId)', 'userCount')
          .getRawOne()
          .then((r) => parseInt(r?.userCount || '0', 10));
        const totalPurchases = await this.purchasesRepo.count();
        return userCount > 0 ? totalPurchases / userCount : 0;
      })(),
      
      this.purchasesRepo
        .createQueryBuilder('p')
        .leftJoin(AccumulatorTicket, 'ticket', 'ticket.id = p.accumulatorId')
        .select('p.userId', 'userId')
        .addSelect('COUNT(*)', 'purchaseCount')
        .addSelect('SUM(p.purchasePrice)', 'grossPurchaseTotal')
        .addSelect(
          `SUM(CASE WHEN ticket.result = :won THEN p.purchasePrice ELSE 0 END)`,
          'spentOnWinningCoupons',
        )
        .setParameter('won', 'won')
        .groupBy('p.userId')
        .orderBy('COUNT(*)', 'DESC')
        .limit(10)
        .getRawMany(),
    ]);

    return {
      activeUsers,
      newUsers,
      returningUsers,
      avgPicksPerUser,
      avgPurchasesPerUser,
      topUsers: topUsers.map((u) => {
        const spentOnWinningCoupons = parseFloat(
          u.spentOnWinningCoupons ?? (u as Record<string, string>).spentonwinningcoupons ?? '0',
        );
        return {
          userId: u.userId,
          purchaseCount: parseInt(u.purchaseCount ?? (u as Record<string, string>).purchasecount ?? '0', 10),
          grossPurchaseTotal: parseFloat(
            u.grossPurchaseTotal ?? (u as Record<string, string>).grosspurchasetotal ?? '0',
          ),
          spentOnWinningCoupons,
          totalSpent: spentOnWinningCoupons,
        };
      }),
    };
  }

  // Revenue analytics
  async getRevenueAnalytics(startDate?: Date, endDate?: Date) {
    const buildBaseQuery = () => {
      const qb = this.purchasesRepo.createQueryBuilder('p');
      if (startDate && endDate) {
        qb.where('p.purchasedAt >= :startDate', { startDate });
        qb.andWhere('p.purchasedAt <= :endDate', { endDate });
      }
      return qb;
    };

    const [
      totalRevenue,
      avgOrderValue,
      topSellingPicks,
      revenueByTipster,
      revenueTrend,
    ] = await Promise.all([
      buildBaseQuery()
        .select('SUM(p.purchasePrice)', 'total')
        .getRawOne()
        .then((r) => parseFloat(r?.total || '0')),
      
      buildBaseQuery()
        .select('AVG(p.purchasePrice)', 'avg')
        .getRawOne()
        .then((r) => parseFloat(r?.avg || '0')),
      
      buildBaseQuery()
        .select('p.accumulatorId', 'pickId')
        .addSelect('COUNT(*)', 'sales')
        .addSelect('SUM(p.purchasePrice)', 'revenue')
        .groupBy('p.accumulatorId')
        .orderBy('COUNT(*)', 'DESC')
        .limit(10)
        .getRawMany(),
      
      buildBaseQuery()
        .innerJoin('accumulator_tickets', 't', 't.id = p.accumulatorId')
        .select('t.userId', 'tipsterId')
        .addSelect('SUM(p.purchasePrice)', 'revenue')
        .addSelect('COUNT(*)', 'sales')
        .groupBy('t.userId')
        .orderBy('SUM(p.purchasePrice)', 'DESC')
        .limit(10)
        .getRawMany(),
      
      buildBaseQuery()
        .select('TO_CHAR(p.purchasedAt, \'YYYY-MM-DD\')', 'date')
        .addSelect('SUM(p.purchasePrice)', 'revenue')
        .addSelect('COUNT(*)', 'count')
        .groupBy('TO_CHAR(p.purchasedAt, \'YYYY-MM-DD\')')
        .orderBy('date', 'ASC')
        .limit(30)
        .getRawMany(),
    ]);

    return {
      totalRevenue,
      avgOrderValue,
      topSellingPicks: topSellingPicks.map((p) => ({
        pickId: p.pickId,
        sales: parseInt(p.sales, 10),
        revenue: parseFloat(p.revenue || '0'),
      })),
      revenueByTipster: revenueByTipster.map((r) => ({
        tipsterId: r.tipsterId,
        revenue: parseFloat(r.revenue || '0'),
        sales: parseInt(r.sales, 10),
      })),
      revenueTrend: revenueTrend.map((r) => ({
        date: r.date,
        revenue: parseFloat(r.revenue || '0'),
        count: parseInt(r.count, 10),
      })),
    };
  }

  // Pick performance analytics - uses accumulator_tickets + predictions (AI picks)
  async getPickPerformanceAnalytics() {
    const [
      ticketTotal,
      ticketWon,
      ticketLost,
      ticketPending,
      ticketAvgOdds,
      ticketTop,
      predTotal,
      predWon,
      predLost,
      predPending,
      predAvgOdds,
      predTop,
    ] = await Promise.all([
      this.ticketsRepo.count(),
      this.ticketsRepo.count({ where: { result: 'won' } }),
      this.ticketsRepo.count({ where: { result: 'lost' } }),
      this.ticketsRepo.count({ where: { result: 'pending' } }),
      this.ticketsRepo.createQueryBuilder('t').select('AVG(t.totalOdds)', 'avg').getRawOne().then((r) => parseFloat(r?.avg || '0')),
      this.ticketsRepo
        .createQueryBuilder('t')
        .innerJoin('tipsters', 'ts', 'ts.user_id = t.user_id')
        .select('ts.id', 'tipsterId')
        .addSelect('COUNT(*)', 'totalPicks')
        .addSelect('SUM(CASE WHEN t.result = \'won\' THEN 1 ELSE 0 END)', 'wonPicks')
        .addSelect('SUM(CASE WHEN t.result = \'lost\' THEN 1 ELSE 0 END)', 'lostPicks')
        .groupBy('ts.id')
        .orderBy('SUM(CASE WHEN t.result = \'won\' THEN 1 ELSE 0 END)', 'DESC')
        .limit(10)
        .getRawMany(),
      this.predictionRepo.count(),
      this.predictionRepo.count({ where: { status: 'won' } }),
      this.predictionRepo.count({ where: { status: 'lost' } }),
      this.predictionRepo.count({ where: { status: 'pending' } }),
      this.predictionRepo.createQueryBuilder('p').select('AVG(p.combinedOdds)', 'avg').getRawOne().then((r) => parseFloat(r?.avg || '0')),
      this.predictionRepo
        .createQueryBuilder('p')
        .select('p.tipsterId', 'tipsterId')
        .addSelect('COUNT(*)', 'totalPicks')
        .addSelect('SUM(CASE WHEN p.status = \'won\' THEN 1 ELSE 0 END)', 'wonPicks')
        .addSelect('SUM(CASE WHEN p.status = \'lost\' THEN 1 ELSE 0 END)', 'lostPicks')
        .groupBy('p.tipsterId')
        .orderBy('SUM(CASE WHEN p.status = \'won\' THEN 1 ELSE 0 END)', 'DESC')
        .limit(10)
        .getRawMany(),
    ]);

    const totalPicks = ticketTotal + predTotal;
    const wonPicks = ticketWon + predWon;
    const lostPicks = ticketLost + predLost;
    const pendingPicks = ticketPending + predPending;
    const totalSettled = wonPicks + lostPicks;
    const avgOdds =
      totalPicks > 0
        ? (ticketAvgOdds * ticketTotal + predAvgOdds * predTotal) / totalPicks
        : 0;

    const performerMap = new Map<number, { totalPicks: number; wonPicks: number; lostPicks: number }>();
    for (const p of ticketTop) {
      performerMap.set(p.tipsterId, {
        totalPicks: parseInt(p.totalPicks, 10),
        wonPicks: parseInt(p.wonPicks, 10),
        lostPicks: parseInt(p.lostPicks, 10),
      });
    }
    for (const p of predTop) {
      const curr = { totalPicks: parseInt(p.totalPicks, 10), wonPicks: parseInt(p.wonPicks, 10), lostPicks: parseInt(p.lostPicks, 10) };
      const existing = performerMap.get(p.tipsterId);
      if (existing) {
        existing.totalPicks += curr.totalPicks;
        existing.wonPicks += curr.wonPicks;
        existing.lostPicks += curr.lostPicks;
      } else {
        performerMap.set(p.tipsterId, curr);
      }
    }
    const topPerformers = Array.from(performerMap.entries())
      .map(([tipsterId, s]) => ({
        tipsterId,
        totalPicks: s.totalPicks,
        wonPicks: s.wonPicks,
        lostPicks: s.lostPicks,
        winRate: s.wonPicks + s.lostPicks > 0 ? (s.wonPicks / (s.wonPicks + s.lostPicks)) * 100 : 0,
      }))
      .sort((a, b) => b.winRate - a.winRate)
      .slice(0, 10);

    return {
      totalPicks,
      wonPicks,
      lostPicks,
      pendingPicks,
      avgOdds,
      winRate: totalSettled > 0 ? (wonPicks / totalSettled) * 100 : 0,
      topPerformers,
    };
  }

  // Engagement metrics
  async getEngagementMetrics() {
    const [
      totalNotifications,
      readNotifications,
      avgNotificationsPerUser,
      activeTipsters,
      avgPicksPerTipster,
      totalReactions,
      totalViews,
    ] = await Promise.all([
      this.notificationsRepo.count(),
      this.notificationsRepo.count({ where: { isRead: true } }),
      
      this.notificationsRepo
        .createQueryBuilder('n')
        .select('AVG(notif_count)', 'avg')
        .from((qb) => {
          return qb
            .select('user_id', 'user_id')
            .addSelect('COUNT(*)', 'notif_count')
            .from('notifications', 'n2')
            .groupBy('user_id');
        }, 'sub')
        .getRawOne()
        .then((r) => parseFloat(r?.avg || '0')),
      
      this.tipsterRepo.count({ where: { isActive: true } }),
      
      (async () => {
        const [ticketCount, predCount, tipsterCount] = await Promise.all([
          this.ticketsRepo.count(),
          this.predictionRepo.count(),
          this.tipsterRepo.count({ where: { isActive: true } }),
        ]);
        const totalPicks = ticketCount + predCount;
        return tipsterCount > 0 ? totalPicks / tipsterCount : 0;
      })(),
      this.reactionRepo.count(),
      this.marketplaceRepo
        .createQueryBuilder('m')
        .select('COALESCE(SUM(m.viewCount), 0)', 'total')
        .getRawOne()
        .then((r) => parseInt(r?.total || '0', 10)),
    ]);

    return {
      totalNotifications,
      readNotifications,
      unreadNotifications: totalNotifications - readNotifications,
      readRate: totalNotifications > 0 ? (readNotifications / totalNotifications) * 100 : 0,
      avgNotificationsPerUser,
      activeTipsters,
      avgPicksPerTipster,
      totalReactions,
      totalViews,
    };
  }


  /** Purchases tied to a marketplace listing (same scope as public homepage stats). */
  private async mpPurchasesSince(since: Date): Promise<number> {
    return this.purchasesRepo
      .createQueryBuilder('p')
      .where('p.purchasedAt >= :since', { since })
      .andWhere(
        `EXISTS (SELECT 1 FROM pick_marketplace pm WHERE pm.accumulator_id = p.accumulator_id)`,
      )
      .getCount();
  }

  private async mpRevenueSince(since: Date): Promise<number> {
    const r = await this.purchasesRepo
      .createQueryBuilder('p')
      .select('COALESCE(SUM(p.purchasePrice), 0)', 'total')
      .where('p.purchasedAt >= :since', { since })
      .andWhere(
        `EXISTS (SELECT 1 FROM pick_marketplace pm WHERE pm.accumulator_id = p.accumulator_id)`,
      )
      .getRawOne();
    return parseFloat(String((r as { total?: string })?.total ?? '0'));
  }

  // Real-time stats
  async getRealTimeStats() {
    const now = new Date();
    const last24Hours = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const last7Days = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const last30Days = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const memberRoles = [UserRole.USER, UserRole.TIPSTER];
    const countNewMembersSince = (since: Date) =>
      this.usersRepo
        .createQueryBuilder('u')
        .where('u.createdAt >= :since', { since })
        .andWhere('u.role IN (:...roles)', { roles: memberRoles })
        .getCount();

    const [
      users24h,
      users7d,
      users30d,
      picksResult,
      purchases24h,
      purchases7d,
      purchases30d,
      revenue24h,
      revenue7d,
      revenue30d,
      mpPurchases24h,
      mpPurchases7d,
      mpPurchases30d,
      mpRevenue24h,
      mpRevenue7d,
      mpRevenue30d,
    ] = await Promise.all([
      countNewMembersSince(last24Hours),
      countNewMembersSince(last7Days),
      countNewMembersSince(last30Days),
      (async () => {
        const [t24, t7, t30, p24, p7, p30] = await Promise.all([
          this.ticketsRepo.count({ where: { createdAt: MoreThanOrEqual(last24Hours) } }),
          this.ticketsRepo.count({ where: { createdAt: MoreThanOrEqual(last7Days) } }),
          this.ticketsRepo.count({ where: { createdAt: MoreThanOrEqual(last30Days) } }),
          this.predictionRepo.count({ where: { createdAt: MoreThanOrEqual(last24Hours) } }),
          this.predictionRepo.count({ where: { createdAt: MoreThanOrEqual(last7Days) } }),
          this.predictionRepo.count({ where: { createdAt: MoreThanOrEqual(last30Days) } }),
        ]);
        return { last24h: t24 + p24, last7d: t7 + p7, last30d: t30 + p30 };
      })(),
      
      this.purchasesRepo.count({ where: { purchasedAt: MoreThanOrEqual(last24Hours) } }),
      this.purchasesRepo.count({ where: { purchasedAt: MoreThanOrEqual(last7Days) } }),
      this.purchasesRepo.count({ where: { purchasedAt: MoreThanOrEqual(last30Days) } }),
      
      this.purchasesRepo
        .createQueryBuilder('p')
        .select('SUM(p.purchasePrice)', 'total')
        .where('p.purchasedAt >= :date', { date: last24Hours })
        .getRawOne()
        .then((r) => parseFloat(r?.total || '0')),
      
      this.purchasesRepo
        .createQueryBuilder('p')
        .select('SUM(p.purchasePrice)', 'total')
        .where('p.purchasedAt >= :date', { date: last7Days })
        .getRawOne()
        .then((r) => parseFloat(r?.total || '0')),
      
      this.purchasesRepo
        .createQueryBuilder('p')
        .select('SUM(p.purchasePrice)', 'total')
        .where('p.purchasedAt >= :date', { date: last30Days })
        .getRawOne()
        .then((r) => parseFloat(r?.total || '0')),

      this.mpPurchasesSince(last24Hours),
      this.mpPurchasesSince(last7Days),
      this.mpPurchasesSince(last30Days),
      this.mpRevenueSince(last24Hours),
      this.mpRevenueSince(last7Days),
      this.mpRevenueSince(last30Days),
    ]);

    return {
      users: { last24h: users24h, last7d: users7d, last30d: users30d },
      picks: { last24h: picksResult.last24h, last7d: picksResult.last7d, last30d: picksResult.last30d },
      purchases: { last24h: purchases24h, last7d: purchases7d, last30d: purchases30d },
      revenue: { last24h: revenue24h, last7d: revenue7d, last30d: revenue30d },
      marketplace: {
        purchases: { last24h: mpPurchases24h, last7d: mpPurchases7d, last30d: mpPurchases30d },
        revenue: { last24h: mpRevenue24h, last7d: mpRevenue7d, last30d: mpRevenue30d },
      },
    };
  }

  /**
   * User cohorts - signups by week
   */
  async getUserCohorts(days = 90) {
    const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const rows = await this.usersRepo
      .createQueryBuilder('u')
      .select(`TO_CHAR(u.createdAt, 'IYYY-"W"IW')`, 'week')
      .addSelect('COUNT(*)', 'count')
      .where('u.createdAt >= :start', { start })
      .andWhere('u.role != :role', { role: UserRole.ADMIN })
      .groupBy(`TO_CHAR(u.createdAt, 'IYYY-"W"IW')`)
      .orderBy('week', 'ASC')
      .getRawMany();
    return rows.map((r) => ({ week: r.week, signups: parseInt(r.count, 10) }));
  }

  /**
   * Retention - users active in period who were also active in previous period
   */
  async getRetentionMetrics() {
    const now = new Date();
    const last7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const last14d = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

    const [activeLast7d, activeLast14d, activeBoth] = await Promise.all([
      this.usersRepo
        .createQueryBuilder('u')
        .where('u.lastLogin >= :date', { date: last7d })
        .andWhere('u.role != :role', { role: UserRole.ADMIN })
        .getCount(),
      this.usersRepo
        .createQueryBuilder('u')
        .where('u.lastLogin >= :date', { date: last14d })
        .andWhere('u.role != :role', { role: UserRole.ADMIN })
        .getCount(),
      this.usersRepo
        .createQueryBuilder('u')
        .where('u.lastLogin >= :date', { date: last7d })
        .andWhere('u.createdAt < :date', { date: last7d })
        .andWhere('u.role != :role', { role: UserRole.ADMIN })
        .getCount(),
    ]);

    return {
      activeLast7d,
      activeLast14d,
      returningUsers: activeBoth,
      retentionRate: activeLast14d > 0 ? (activeLast7d / activeLast14d) * 100 : 0,
    };
  }

  /** Classify referrer into traffic source. Prefer stored ingest class, then UTMs/UA/document.referrer. */
  private resolveTrafficSource(row: {
    traffic_source?: string | null;
    utm_source?: string | null;
    utm_medium?: string | null;
    referrer?: string | null;
    user_agent?: string | null;
    page?: string | null;
  }): TrafficSource {
    const stored = (row.traffic_source || '').trim().toLowerCase();
    if ((TRAFFIC_SOURCES as readonly string[]).includes(stored)) return stored as TrafficSource;
    return classifyTrafficSource({
      utmSource: row.utm_source,
      utmMedium: row.utm_medium,
      landingReferrer: row.referrer,
      userAgent: row.user_agent,
      page: row.page,
    });
  }

  /**
   * Comprehensive visitor analytics from self-hosted tracking (visitor_sessions).
   * No placeholders; returns real data or zeros.
   */
  /**
   * Who was active in a time window: logged-in members (by user id) and guests (by device).
   * A device that signed in during the window is attributed to that member, not counted as a guest.
   * Members whose last login falls in the window are included even without tracked page views.
   */
  async getActiveUsers(opts: {
    windowMinutes: number;
    type: 'all' | 'members' | 'guests';
    search?: string;
    includeAdmins?: boolean;
    page: number;
    limit: number;
  }) {
    const since = new Date(Date.now() - opts.windowMinutes * 60 * 1000);
    const search = opts.search?.trim().slice(0, 64) || null;
    const includeAdmins = !!opts.includeAdmins;

    const baseCte = `
      WITH w AS (
        SELECT user_id, ${UNIQUE_DEVICE_SQL} AS dev, session_id, page, country, device_type, traffic_source, created_at
        FROM visitor_sessions
        WHERE created_at >= $1
      ),
      dm AS (
        SELECT dev, MAX(user_id) AS uid FROM w WHERE user_id IS NOT NULL GROUP BY dev
      ),
      agg AS (
        SELECT
          COALESCE(w.user_id, dm.uid) AS uid,
          CASE WHEN COALESCE(w.user_id, dm.uid) IS NULL THEN w.dev END AS guest_dev,
          MAX(w.created_at) AS last_seen,
          MIN(w.created_at) AS first_seen,
          COUNT(*)::int AS page_views,
          COUNT(DISTINCT w.session_id)::int AS sessions,
          (ARRAY_AGG(w.page ORDER BY w.created_at DESC))[1] AS last_page,
          (ARRAY_AGG(w.country ORDER BY w.created_at DESC))[1] AS country,
          (ARRAY_AGG(w.device_type ORDER BY w.created_at DESC))[1] AS device_type,
          (ARRAY_AGG(w.traffic_source ORDER BY w.created_at ASC))[1] AS source
        FROM w LEFT JOIN dm ON dm.dev = w.dev
        GROUP BY 1, 2
      ),
      logins AS (
        SELECT u.id AS uid, NULL::varchar AS guest_dev, u.last_login AS last_seen, u.last_login AS first_seen,
               0 AS page_views, 0 AS sessions, NULL::varchar AS last_page, NULL::varchar AS country,
               NULL::varchar AS device_type, NULL::varchar AS source
        FROM users u
        WHERE u.last_login >= $1
          AND NOT EXISTS (SELECT 1 FROM agg WHERE agg.uid = u.id)
      ),
      act AS (
        SELECT a.*, u.username, u.display_name, u.email, u.role, u.avatar, u.created_at AS joined_at
        FROM (SELECT * FROM agg UNION ALL SELECT * FROM logins) a
        LEFT JOIN users u ON u.id = a.uid
        WHERE ($2::boolean OR u.role IS NULL OR u.role <> 'admin')
      )`;

    const filters: string[] = [];
    const params: unknown[] = [since, includeAdmins];
    if (opts.type === 'members') filters.push('uid IS NOT NULL');
    if (opts.type === 'guests') filters.push('uid IS NULL');
    if (search) {
      params.push(`%${search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
      const i = params.length;
      filters.push(`(username ILIKE $${i} OR display_name ILIKE $${i} OR email ILIKE $${i})`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';

    const limit = Math.min(Math.max(opts.limit, 1), 200);
    const page = Math.max(opts.page, 1);
    const offset = (page - 1) * limit;

    const [list, totals] = await Promise.all([
      this.visitorRepo.manager.query(
        `${baseCte}
         SELECT *, COUNT(*) OVER()::int AS total_count FROM act ${where}
         ORDER BY last_seen DESC NULLS LAST
         LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
      this.visitorRepo.manager.query(
        `${baseCte}
         SELECT COUNT(*) FILTER (WHERE uid IS NOT NULL)::int AS members,
                COUNT(*) FILTER (WHERE uid IS NULL)::int AS guests
         FROM act`,
        [since, includeAdmins],
      ),
    ]);

    type Row = {
      uid: number | null;
      guest_dev: string | null;
      last_seen: Date | null;
      first_seen: Date | null;
      page_views: number;
      sessions: number;
      last_page: string | null;
      country: string | null;
      device_type: string | null;
      source: string | null;
      username: string | null;
      display_name: string | null;
      email: string | null;
      role: string | null;
      avatar: string | null;
      joined_at: Date | null;
      total_count: number;
    };
    const rows = list as Row[];
    const members = Number(totals?.[0]?.members) || 0;
    const guests = Number(totals?.[0]?.guests) || 0;

    return {
      windowMinutes: opts.windowMinutes,
      since: since.toISOString(),
      counts: { members, guests, total: members + guests },
      total: rows[0]?.total_count ?? 0,
      page,
      limit,
      items: rows.map((r) => ({
        kind: r.uid != null ? ('member' as const) : ('guest' as const),
        userId: r.uid,
        username: r.username,
        displayName: r.display_name,
        email: r.email,
        role: r.role,
        avatar: r.avatar,
        joinedAt: r.joined_at,
        guestId: r.uid == null && r.guest_dev ? r.guest_dev.slice(-6) : null,
        lastSeen: r.last_seen,
        firstSeen: r.first_seen,
        pageViews: Number(r.page_views) || 0,
        sessions: Number(r.sessions) || 0,
        lastPage: r.last_page,
        country: r.country,
        deviceType: r.device_type,
        source: r.source,
        trackedActivity: (Number(r.page_views) || 0) > 0,
      })),
    };
  }

  async getVisitorStats(days = 7) {
    const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
    const todayStart = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');

    const countPair = (since: Date | null) =>
      this.visitorRepo.manager
        .query(
          since
            ? `SELECT COUNT(DISTINCT session_id)::int as sessions,
                      COUNT(DISTINCT ${UNIQUE_DEVICE_SQL})::int as devices
               FROM visitor_sessions WHERE created_at >= $1`
            : `SELECT COUNT(DISTINCT session_id)::int as sessions,
                      COUNT(DISTINCT ${UNIQUE_DEVICE_SQL})::int as devices
               FROM visitor_sessions`,
          since ? [since] : [],
        )
        .then((r: { sessions: number; devices: number }[]) => ({
          sessions: Number(r?.[0]?.sessions) || 0,
          devices: Number(r?.[0]?.devices) || 0,
        }));

    const [
      periodCounts,
      pageViews,
      byPage,
      allTimeCounts,
      todayCounts,
      todayPageViews,
      activeSessionsNow,
      dailyBreakdown,
      sourceRows,
      deviceBreakdown,
      byCountry,
      avgSessionDurationSec,
    ] = await Promise.all([
      countPair(start),
      this.visitorRepo.count({ where: { createdAt: MoreThanOrEqual(start) } }),
      this.visitorRepo
        .createQueryBuilder('v')
        .select('v.page', 'page')
        .addSelect('COUNT(*)', 'views')
        .where('v.createdAt >= :start', { start })
        .andWhere('v.page IS NOT NULL')
        .groupBy('v.page')
        .orderBy('COUNT(*)', 'DESC')
        .limit(25)
        .getRawMany(),
      countPair(null),
      countPair(todayStart),
      this.visitorRepo.count({ where: { createdAt: MoreThanOrEqual(todayStart) } }),
      this.visitorRepo
        .createQueryBuilder('v')
        .select('COUNT(DISTINCT v.sessionId)', 'count')
        .where('v.createdAt >= :fiveMinAgo', { fiveMinAgo })
        .getRawOne()
        .then((r) => parseInt(r?.count || '0', 10)),
      this.visitorRepo.manager.query(
        `SELECT DATE(created_at) as date,
                COUNT(DISTINCT session_id)::int as "uniqueSessions",
                COUNT(DISTINCT ${UNIQUE_DEVICE_SQL})::int as "uniqueDevices",
                COUNT(*)::int as "pageViews"
         FROM visitor_sessions
         WHERE created_at >= $1
         GROUP BY DATE(created_at)
         ORDER BY date ASC`,
        [start],
      ) as Promise<{ date: string; uniqueSessions: number; uniqueDevices: number; pageViews: number }[]>,
      this.visitorRepo.manager.query(
        `SELECT traffic_source, utm_source, utm_medium, referrer, user_agent, page FROM (
           SELECT DISTINCT ON (session_id) session_id, traffic_source, utm_source, utm_medium, referrer, user_agent, page
           FROM visitor_sessions
           WHERE created_at >= $1
           ORDER BY session_id, created_at ASC
         ) sub`,
        [start],
      ) as Promise<
        {
          traffic_source: string | null;
          utm_source: string | null;
          utm_medium: string | null;
          referrer: string | null;
          user_agent: string | null;
          page: string | null;
        }[]
      >,
      this.visitorRepo.manager.query(
        `SELECT COALESCE(device_type, 'unknown') as device, COUNT(DISTINCT session_id)::int as count
         FROM visitor_sessions WHERE created_at >= $1 GROUP BY COALESCE(device_type, 'unknown')`,
        [start],
      ) as Promise<{ device: string; count: number }[]>,
      this.visitorRepo.manager.query(
        `SELECT COALESCE(country, 'unknown') as country, COUNT(DISTINCT session_id)::int as count
         FROM visitor_sessions WHERE created_at >= $1 GROUP BY COALESCE(country, 'unknown') ORDER BY count DESC LIMIT 15`,
        [start],
      ) as Promise<{ country: string; count: number }[]>,
      this.visitorRepo.manager
        .query(
          `SELECT AVG(duration_sec)::float as avg_sec FROM (
             SELECT EXTRACT(EPOCH FROM (MAX(created_at) - MIN(created_at))) as duration_sec
             FROM visitor_sessions WHERE created_at >= $1 GROUP BY session_id HAVING COUNT(*) > 1
           ) sub`,
          [start],
        )
        .then((r: { avg_sec: number }[]) => r?.[0]?.avg_sec ?? 0),
    ]);

    const uniqueSessions = periodCounts.sessions;
    const uniqueDevices = periodCounts.devices;
    const sourceCounts: Record<string, number> = Object.fromEntries(TRAFFIC_SOURCES.map((s) => [s, 0]));
    for (const row of sourceRows || []) {
      const src = this.resolveTrafficSource(row);
      sourceCounts[src] = (sourceCounts[src] || 0) + 1;
    }
    const totalForSources = Object.values(sourceCounts).reduce((a, b) => a + b, 0);
    const trafficSources = TRAFFIC_SOURCES.map((source) => ({
      source,
      count: sourceCounts[source] || 0,
      percent: totalForSources > 0 ? Math.round(((sourceCounts[source] || 0) / totalForSources) * 1000) / 10 : 0,
    }));

    return {
      uniqueSessions,
      uniqueDevices,
      pageViews,
      topPages: (byPage || []).map((r: any) => ({ page: r.page || '/', views: parseInt(r.views, 10) })),
      dailyVisitors: (dailyBreakdown || []).map((r: any) => ({
        date: typeof r.date === 'string' ? r.date : r.date?.toISOString?.()?.slice(0, 10) ?? '',
        uniqueSessions: typeof r.uniqueSessions === 'number' ? r.uniqueSessions : parseInt(String(r?.uniqueSessions ?? 0), 10),
        uniqueDevices:
          typeof r.uniqueDevices === 'number' ? r.uniqueDevices : parseInt(String(r?.uniqueDevices ?? 0), 10),
        pageViews: typeof r.pageViews === 'number' ? r.pageViews : parseInt(String(r?.pageViews ?? 0), 10),
      })),
      todayVisitors: todayCounts.sessions,
      todaySessions: todayCounts.sessions,
      todayDevices: todayCounts.devices,
      todayPageViews,
      totalVisitors: allTimeCounts.sessions,
      totalDevices: allTimeCounts.devices,
      activeSessionsNow,
      trafficSources,
      deviceBreakdown: (deviceBreakdown || []).map((r: any) => ({ device: r.device, count: Number(r.count) || 0 })),
      byCountry: (byCountry || []).map((r: any) => ({ country: r.country, count: Number(r.count) || 0 })),
      avgSessionDurationSec: typeof avgSessionDurationSec === 'number' ? avgSessionDurationSec : 0,
      conversionBySource: await this.getConversionBySource(start),
    };
  }

  /** Sessions with logged-in user, by traffic source (engagement attribution) */
  private async getConversionBySource(start: Date): Promise<{ source: string; sessions: number; percent: number }[]> {
    const rows = (await this.visitorRepo.manager.query(
      `SELECT traffic_source, utm_source, utm_medium, referrer, user_agent, page FROM (
         SELECT DISTINCT ON (session_id) session_id, traffic_source, utm_source, utm_medium, referrer, user_agent, page, user_id
         FROM visitor_sessions
         WHERE created_at >= $1 AND user_id IS NOT NULL
         ORDER BY session_id, created_at ASC
       ) sub`,
      [start],
    )) as {
      traffic_source: string | null;
      utm_source: string | null;
      utm_medium: string | null;
      referrer: string | null;
      user_agent: string | null;
      page: string | null;
    }[];
    const counts: Record<string, number> = Object.fromEntries(TRAFFIC_SOURCES.map((s) => [s, 0]));
    for (const r of rows) {
      const src = this.resolveTrafficSource(r);
      counts[src] = (counts[src] || 0) + 1;
    }
    const total = rows.length;
    return TRAFFIC_SOURCES.map((source) => ({
      source,
      sessions: counts[source] || 0,
      percent: total > 0 ? Math.round(((counts[source] || 0) / total) * 1000) / 10 : 0,
    }));
  }

  /**
   * AI Dashboard metrics (system health, tipster performance, platform engagement)
   */
  async getAiDashboardMetrics() {
    const today = new Date().toISOString().slice(0, 10);
    const todayStart = new Date(today + 'T00:00:00Z');
    const todayEnd = new Date(today + 'T23:59:59.999Z');

    const [
      predictionsGeneratedToday,
      tipsterStats,
      activeUsersToday,
      predictionsViewedToday,
      predictionsFollowedToday,
      newFollowersToday,
      errorsTodayRow,
    ] = await Promise.all([
      this.predictionRepo
        .createQueryBuilder('p')
        .where('p.predictionDate = :date', { date: today })
        .getCount(),
      this.tipsterRepo
        .createQueryBuilder('t')
        .select('AVG(t.roi)', 'avgRoi')
        .addSelect('MAX(t.roi)', 'bestRoi')
        .addSelect('MIN(t.roi)', 'worstRoi')
        .addSelect('COALESCE(SUM(t.totalProfit), 0)', 'totalProfit')
        .where('t.isActive = :active', { active: true })
        .getRawOne(),
      this.usersRepo.count({
        where: {
          role: UserRole.USER,
          lastLogin: Between(todayStart, todayEnd),
        },
      }),
      this.predictionRepo
        .createQueryBuilder('p')
        .select('COALESCE(SUM(p.views), 0)', 'total')
        .where('p.predictionDate = :date', { date: today })
        .getRawOne()
        .then((r) => parseFloat(r?.total || '0')),
      this.predictionRepo
        .createQueryBuilder('p')
        .select('COALESCE(SUM(p.followersWhoPlaced), 0)', 'total')
        .where('p.predictionDate = :date', { date: today })
        .getRawOne()
        .then((r) => parseFloat(r?.total || '0')),
      this.tipsterRepo.manager.query(
        `SELECT COUNT(*)::int as count FROM tipster_follows WHERE followed_at >= $1 AND followed_at <= $2`,
        [todayStart, todayEnd],
      ).then((r: { count?: string }[]) => parseInt(r?.[0]?.count || '0', 10)),
      this.analyticsDailyRepo.findOne({ where: { date: today }, select: ['errorsCount'] }),
    ]);

    const tipster = tipsterStats as any;
    const avgRoi = parseFloat(tipster?.avgroi || '0') || 0;
    const bestRoi = parseFloat(tipster?.bestroi || '0') || 0;
    const worstRoi = parseFloat(tipster?.worstroi || '0') || 0;
    const totalProfit = parseFloat(tipster?.totalprofit || '0') || 0;

    const errorsToday = errorsTodayRow?.errorsCount ?? 0;

    return {
      system_health: {
        predictions_generated_today: predictionsGeneratedToday,
        api_uptime: null as number | null, // Requires APM (e.g. Sentry, Datadog)
        average_response_time: null as number | null, // Requires APM
        errors_today: errorsToday,
      },
      tipster_performance: {
        avg_roi_all_tipsters: Math.round(avgRoi * 100) / 100,
        best_tipster_roi: Math.round(bestRoi * 100) / 100,
        worst_tipster_roi: Math.round(worstRoi * 100) / 100,
        total_profit_all_tipsters: Math.round(totalProfit * 100) / 100,
      },
      platform_engagement: {
        active_users_today: activeUsersToday,
        predictions_viewed_today: Math.round(predictionsViewedToday),
        predictions_followed_today: Math.round(predictionsFollowedToday),
        new_followers_today: newFollowersToday,
      },
    };
  }

  /**
   * Breakdown of pick counts, revenue, win rate and avg odds per sport.
   * Covers all settled + pending accumulator tickets.
   */
  async getSportBreakdown(): Promise<Array<{
    sport: string;
    totalPicks: number;
    wonPicks: number;
    lostPicks: number;
    pendingPicks: number;
    winRate: number;
    revenue: number;
    avgOdds: number;
  }>> {
    const rows = await this.ticketsRepo
      .createQueryBuilder('t')
      .select('t.sport', 'sport')
      .addSelect('COUNT(*)', 'total')
      .addSelect('SUM(CASE WHEN t.result = :won THEN 1 ELSE 0 END)', 'won')
      .addSelect('SUM(CASE WHEN t.result = :lost THEN 1 ELSE 0 END)', 'lost')
      .addSelect('SUM(CASE WHEN t.result = :pending THEN 1 ELSE 0 END)', 'pending')
      .addSelect('COALESCE(SUM(CASE WHEN t.price > 0 THEN t.price ELSE 0 END), 0)', 'revenue')
      .addSelect('COALESCE(AVG(t.totalOdds), 0)', 'avgOdds')
      .setParameter('won', 'won')
      .setParameter('lost', 'lost')
      .setParameter('pending', 'pending')
      .groupBy('t.sport')
      .orderBy('COUNT(*)', 'DESC')
      .getRawMany();

    return rows.map((r) => {
      const total = Number(r.total) || 0;
      const won = Number(r.won) || 0;
      const lost = Number(r.lost) || 0;
      const settled = won + lost;
      return {
        sport: r.sport || 'Football',
        totalPicks: total,
        wonPicks: won,
        lostPicks: lost,
        pendingPicks: Number(r.pending) || 0,
        winRate: settled > 0 ? Math.round((won / settled) * 1000) / 10 : 0,
        revenue: Math.round(Number(r.revenue) * 100) / 100,
        avgOdds: Math.round(Number(r.avgOdds) * 100) / 100,
      };
    });
  }

  /**
   * Daily revenue trend for the last N days, optionally broken down by sport.
   */
  async getRevenueTrend(days = 30): Promise<
    Array<{
      date: string;
      revenue: number;
      purchases: number;
      marketplaceRevenue: number;
      marketplacePurchases: number;
    }>
  > {
    const startDate = new Date(Date.now() - days * 86_400_000);
    const [allRows, mpRows] = await Promise.all([
      this.purchasesRepo
        .createQueryBuilder('p')
        .select("TO_CHAR(p.purchasedAt, 'YYYY-MM-DD')", 'date')
        .addSelect('COALESCE(SUM(p.purchasePrice), 0)', 'revenue')
        .addSelect('COUNT(*)', 'purchases')
        .where('p.purchasedAt >= :startDate', { startDate })
        .andWhere('p.purchasePrice > 0')
        .groupBy("TO_CHAR(p.purchasedAt, 'YYYY-MM-DD')")
        .orderBy('date', 'ASC')
        .getRawMany(),
      this.purchasesRepo
        .createQueryBuilder('p')
        .select("TO_CHAR(p.purchasedAt, 'YYYY-MM-DD')", 'date')
        .addSelect('COALESCE(SUM(p.purchasePrice), 0)', 'revenue')
        .addSelect('COUNT(*)', 'purchases')
        .where('p.purchasedAt >= :startDate', { startDate })
        .andWhere('p.purchasePrice > 0')
        .andWhere(
          `EXISTS (SELECT 1 FROM pick_marketplace pm WHERE pm.accumulator_id = p.accumulator_id)`,
        )
        .groupBy("TO_CHAR(p.purchasedAt, 'YYYY-MM-DD')")
        .orderBy('date', 'ASC')
        .getRawMany(),
    ]);

    const byDate = new Map<
      string,
      { revenue: number; purchases: number; marketplaceRevenue: number; marketplacePurchases: number }
    >();

    const touch = (date: string) => {
      if (!byDate.has(date)) {
        byDate.set(date, { revenue: 0, purchases: 0, marketplaceRevenue: 0, marketplacePurchases: 0 });
      }
      return byDate.get(date)!;
    };

    for (const r of allRows) {
      const row = touch(r.date);
      row.revenue = Math.round(Number(r.revenue) * 100) / 100;
      row.purchases = Number(r.purchases) || 0;
    }
    for (const r of mpRows) {
      const row = touch(r.date);
      row.marketplaceRevenue = Math.round(Number(r.revenue) * 100) / 100;
      row.marketplacePurchases = Number(r.purchases) || 0;
    }

    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, ...v }));
  }

  /**
   * Top tipsters by sport — win rate, ROI, total picks.
   * Returns up to `limit` tipsters per sport (all sports combined, client can filter).
   */
  async getTopTipstersBySport(limit = 5): Promise<Array<{
    sport: string;
    userId: number;
    displayName: string;
    username: string;
    totalPicks: number;
    wonPicks: number;
    winRate: number;
    roi: number;
  }>> {
    const rows = await this.ticketsRepo.query(
      `SELECT
        t.sport,
        u.id            AS "userId",
        COALESCE(ti.display_name, u.display_name, u.email) AS "displayName",
        COALESCE(ti.username, u.username, u.email)         AS "username",
        COUNT(*)::int                                      AS "totalPicks",
        SUM(CASE WHEN t.result = 'won' THEN 1 ELSE 0 END)::int AS "wonPicks",
        SUM(CASE WHEN t.result = 'lost' THEN 1 ELSE 0 END)::int AS "lostPicks",
        COALESCE(SUM(CASE WHEN t.result = 'won' THEN t.total_odds ELSE 0 END), 0) AS "totalOddsWon"
       FROM accumulator_tickets t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN tipsters ti ON ti.user_id = u.id
       WHERE t.result IN ('won', 'lost')
       GROUP BY t.sport, u.id, ti.display_name, u.display_name, u.email, ti.username, u.username
       ORDER BY t.sport, COUNT(*) DESC`,
    );

    // Keep top N per sport
    const bySport = new Map<string, typeof rows>();
    for (const r of rows) {
      const arr = bySport.get(r.sport) ?? [];
      if (arr.length < limit) {
        arr.push(r);
        bySport.set(r.sport, arr);
      }
    }

    const result: ReturnType<typeof this.getTopTipstersBySport> extends Promise<infer T> ? T : never = [];
    for (const [sport, entries] of bySport) {
      for (const r of entries) {
        const won = Number(r.wonPicks) || 0;
        const lost = Number(r.lostPicks) || 0;
        const settled = won + lost;
        const totalOddsWon = Number(r.totalOddsWon) || 0;
        const roi = settled > 0 ? ((totalOddsWon - settled) / settled) * 100 : 0;
        result.push({
          sport,
          userId: Number(r.userId),
          displayName: r.displayName || 'Unknown',
          username: r.username || 'unknown',
          totalPicks: Number(r.totalPicks),
          wonPicks: won,
          winRate: settled > 0 ? Math.round((won / settled) * 1000) / 10 : 0,
          roi: Math.round(roi * 10) / 10,
        });
      }
    }
    return result;
  }

  /**
   * Wallet & withdrawal analytics: deposits vs withdrawals, status mix, queue depth, completion time.
   */
  async getWalletAnalytics(startDate: Date, endDate: Date) {
    const start = new Date(startDate);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setUTCHours(23, 59, 59, 999);

    const format = 'YYYY-MM-DD';

    const [
      depositsSummary,
      byStatusRows,
      inQueueRow,
      avgCompletionRow,
      dailyDeposits,
      dailyWithdrawalRequests,
      dailyWithdrawalCompleted,
    ] = await Promise.all([
      this.depositsRepo
        .createQueryBuilder('d')
        .select('COUNT(*)', 'count')
        .addSelect('COALESCE(SUM(d.amount), 0)', 'amount')
        .where('d.createdAt BETWEEN :start AND :end', { start, end })
        .andWhere('d.status = :st', { st: 'completed' })
        .getRawOne(),
      this.withdrawalsRepo
        .createQueryBuilder('w')
        .select('w.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .addSelect('COALESCE(SUM(w.amount), 0)', 'amount')
        .where('w.createdAt BETWEEN :start AND :end', { start, end })
        .groupBy('w.status')
        .getRawMany(),
      this.withdrawalsRepo
        .createQueryBuilder('w')
        .select('COUNT(*)', 'count')
        .addSelect('COALESCE(SUM(w.amount), 0)', 'amount')
        .where('w.status IN (:...st)', { st: ['pending', 'processing'] })
        .getRawOne(),
      this.withdrawalsRepo
        .createQueryBuilder('w')
        .select('AVG(EXTRACT(EPOCH FROM (w.updatedAt - w.createdAt)) / 3600.0)', 'avgHours')
        .where('w.status = :st', { st: 'completed' })
        .andWhere('w.updatedAt BETWEEN :start AND :end', { start, end })
        .andWhere('w.updatedAt > w.createdAt')
        .getRawOne(),
      this.depositsRepo
        .createQueryBuilder('d')
        .select(`TO_CHAR(d.createdAt, '${format}')`, 'date')
        .addSelect('SUM(d.amount)', 'amount')
        .addSelect('COUNT(*)', 'count')
        .where('d.createdAt BETWEEN :start AND :end', { start, end })
        .andWhere('d.status = :st', { st: 'completed' })
        .groupBy(`TO_CHAR(d.createdAt, '${format}')`)
        .orderBy('date', 'ASC')
        .getRawMany(),
      this.withdrawalsRepo
        .createQueryBuilder('w')
        .select(`TO_CHAR(w.createdAt, '${format}')`, 'date')
        .addSelect('COUNT(*)', 'count')
        .addSelect('COALESCE(SUM(w.amount), 0)', 'amount')
        .where('w.createdAt BETWEEN :start AND :end', { start, end })
        .groupBy(`TO_CHAR(w.createdAt, '${format}')`)
        .orderBy('date', 'ASC')
        .getRawMany(),
      this.withdrawalsRepo
        .createQueryBuilder('w')
        .select(`TO_CHAR(w.updatedAt, '${format}')`, 'date')
        .addSelect('COALESCE(SUM(w.amount), 0)', 'amount')
        .addSelect('COUNT(*)', 'count')
        .where('w.updatedAt BETWEEN :start AND :end', { start, end })
        .andWhere('w.status = :st', { st: 'completed' })
        .groupBy(`TO_CHAR(w.updatedAt, '${format}')`)
        .orderBy('date', 'ASC')
        .getRawMany(),
    ]);

    const statuses = ['pending', 'processing', 'completed', 'failed', 'rejected', 'cancelled'];
    const byStatus: Record<string, { count: number; ghs: number }> = {};
    for (const s of statuses) {
      byStatus[s] = { count: 0, ghs: 0 };
    }
    for (const r of byStatusRows) {
      const st = r.status as string;
      if (byStatus[st]) {
        byStatus[st] = {
          count: parseInt(r.count, 10),
          ghs: parseFloat(r.amount || '0'),
        };
      }
    }

    const requestedInPeriod = Object.values(byStatus).reduce(
      (a, b) => ({ count: a.count + b.count, ghs: a.ghs + b.ghs }),
      { count: 0, ghs: 0 },
    );

    const completedInPeriod = byStatus.completed;

    const avgH = avgCompletionRow?.avgHours != null ? parseFloat(String(avgCompletionRow.avgHours)) : null;

    return {
      period: { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) },
      deposits: {
        completedCount: parseInt(depositsSummary?.count ?? '0', 10),
        completedGhs: parseFloat(depositsSummary?.amount ?? '0'),
      },
      withdrawals: {
        inQueue: {
          count: parseInt(inQueueRow?.count ?? '0', 10),
          ghs: parseFloat(inQueueRow?.amount ?? '0'),
        },
        byStatus,
        requestedInPeriod,
        completedInPeriod: { count: completedInPeriod.count, ghs: completedInPeriod.ghs },
        avgCompletionHours: avgH != null && !Number.isNaN(avgH) ? Math.round(avgH * 10) / 10 : null,
      },
      daily: {
        deposits: dailyDeposits.map((r) => ({
          date: r.date,
          amount: parseFloat(r.amount || '0'),
          count: parseInt(r.count, 10),
        })),
        withdrawalRequests: dailyWithdrawalRequests.map((r) => ({
          date: r.date,
          amount: parseFloat(r.amount || '0'),
          count: parseInt(r.count, 10),
        })),
        withdrawalCompleted: dailyWithdrawalCompleted.map((r) => ({
          date: r.date,
          amount: parseFloat(r.amount || '0'),
          count: parseInt(r.count, 10),
        })),
      },
    };
  }

  /**
   * Acca Generator product analytics for monetization decisions:
   * adoption, retention, funnel, quota pressure, published quality.
   */
  async getAccaGeneratorUsage(days = 30) {
    const windowDays = Math.min(365, Math.max(1, Math.floor(Number(days) || 30)));
    const start = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const db = this.accaRunRepo.manager;

    // Prefer stored risk_level when migration 099 is applied; odd_max fallback always works.
    const riskExpr = `CASE
      WHEN r.odd_max <= 1.45 THEN 'sure'
      WHEN r.odd_max <= 1.80 THEN 'safe'
      WHEN r.odd_max <= 2.50 THEN 'medium'
      ELSE 'high'
    END`;
    let riskSelectExpr = riskExpr;
    try {
      const col = await db.query(`
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'acca_generator_runs' AND column_name = 'risk_level'
        LIMIT 1
      `);
      if (Array.isArray(col) && col.length > 0) {
        riskSelectExpr = `COALESCE(NULLIF(TRIM(r.risk_level), ''), ${riskExpr})`;
      }
    } catch {
      /* keep odd_max inference */
    }

    const pct = (num: number, den: number) =>
      den > 0 ? Math.round((num / den) * 1000) / 10 : 0;

    const eventsTableReady = await db
      .query(`
        SELECT 1 FROM information_schema.tables
        WHERE table_name = 'acca_generator_events'
        LIMIT 1
      `)
      .then((rows: unknown[]) => Array.isArray(rows) && rows.length > 0)
      .catch(() => false);

    const [
      allTime,
      period,
      daily,
      byRisk,
      topUsers,
      recent,
      retentionRows,
      engagementRows,
      funnelRows,
      signalRows,
      qualityRows,
      segmentRows,
    ] = await Promise.all([
      db.query(`
        SELECT
          COUNT(*)::int AS generations,
          COUNT(DISTINCT r.user_id)::int AS unique_users,
          COUNT(*) FILTER (WHERE r.published_ticket_id IS NOT NULL)::int AS published,
          COUNT(DISTINCT r.user_id) FILTER (WHERE u.role IS DISTINCT FROM 'admin')::int AS unique_non_admin_users,
          COUNT(*) FILTER (WHERE u.role IS DISTINCT FROM 'admin')::int AS non_admin_generations
        FROM acca_generator_runs r
        LEFT JOIN users u ON u.id = r.user_id
      `),
      db.query(
        `
        SELECT
          COUNT(*)::int AS generations,
          COUNT(DISTINCT r.user_id)::int AS unique_users,
          COUNT(*) FILTER (WHERE r.published_ticket_id IS NOT NULL)::int AS published,
          COUNT(DISTINCT r.user_id) FILTER (WHERE u.role IS DISTINCT FROM 'admin')::int AS unique_non_admin_users,
          COUNT(*) FILTER (WHERE u.role IS DISTINCT FROM 'admin')::int AS non_admin_generations,
          ROUND(AVG(r.legs_returned)::numeric, 2) AS avg_legs,
          ROUND(AVG(r.combined_odds)::numeric, 3) AS avg_combined_odds
        FROM acca_generator_runs r
        LEFT JOIN users u ON u.id = r.user_id
        WHERE r.created_at >= $1
        `,
        [start],
      ),
      db.query(
        `
        SELECT
          TO_CHAR(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
          COUNT(*)::int AS generations,
          COUNT(DISTINCT r.user_id)::int AS unique_users,
          COUNT(*) FILTER (WHERE r.published_ticket_id IS NOT NULL)::int AS published
        FROM acca_generator_runs r
        WHERE r.created_at >= $1
        GROUP BY 1
        ORDER BY 1 ASC
        `,
        [start],
      ),
      db.query(
        `
        SELECT
          ${riskSelectExpr} AS risk_level,
          COUNT(*)::int AS generations,
          COUNT(DISTINCT r.user_id)::int AS unique_users
        FROM acca_generator_runs r
        WHERE r.created_at >= $1
        GROUP BY 1
        ORDER BY generations DESC
        `,
        [start],
      ),
      db.query(
        `
        SELECT
          r.user_id AS "userId",
          COALESCE(u.username, u.email, 'user-' || r.user_id::text) AS username,
          COALESCE(u.display_name, u.username, '') AS "displayName",
          u.role AS role,
          COUNT(*)::int AS generations,
          COUNT(*) FILTER (WHERE r.published_ticket_id IS NOT NULL)::int AS published,
          MAX(r.created_at) AS "lastUsedAt"
        FROM acca_generator_runs r
        LEFT JOIN users u ON u.id = r.user_id
        WHERE r.created_at >= $1
        GROUP BY r.user_id, u.username, u.email, u.display_name, u.role
        ORDER BY generations DESC
        LIMIT 25
        `,
        [start],
      ),
      db.query(
        `
        SELECT
          r.id,
          r.user_id AS "userId",
          COALESCE(u.username, u.email, 'user-' || r.user_id::text) AS username,
          ${riskSelectExpr} AS "riskLevel",
          r.legs_returned AS legs,
          r.combined_odds AS "combinedOdds",
          r.published_ticket_id AS "publishedTicketId",
          r.created_at AS "createdAt"
        FROM acca_generator_runs r
        LEFT JOIN users u ON u.id = r.user_id
        ORDER BY r.created_at DESC
        LIMIT 20
        `,
      ),
      // Retention: first-time non-admin users in period (eligible windows for D1/D7)
      db.query(
        `
        WITH first_gen AS (
          SELECT r.user_id, MIN(r.created_at) AS first_at
          FROM acca_generator_runs r
          INNER JOIN users u ON u.id = r.user_id AND u.role IS DISTINCT FROM 'admin'
          GROUP BY r.user_id
        ),
        cohort AS (
          SELECT * FROM first_gen
          WHERE first_at >= $1
        )
        SELECT
          COUNT(*)::int AS new_users,
          COUNT(*) FILTER (
            WHERE first_at <= NOW() - INTERVAL '1 day'
              AND EXISTS (
                SELECT 1 FROM acca_generator_runs r2
                WHERE r2.user_id = cohort.user_id
                  AND r2.created_at > cohort.first_at
                  AND r2.created_at <= cohort.first_at + INTERVAL '1 day'
              )
          )::int AS returned_d1,
          COUNT(*) FILTER (WHERE first_at <= NOW() - INTERVAL '1 day')::int AS eligible_d1,
          COUNT(*) FILTER (
            WHERE first_at <= NOW() - INTERVAL '7 days'
              AND EXISTS (
                SELECT 1 FROM acca_generator_runs r2
                WHERE r2.user_id = cohort.user_id
                  AND r2.created_at > cohort.first_at
                  AND r2.created_at <= cohort.first_at + INTERVAL '7 days'
              )
          )::int AS returned_d7,
          COUNT(*) FILTER (WHERE first_at <= NOW() - INTERVAL '7 days')::int AS eligible_d7
        FROM cohort
        `,
        [start],
      ),
      // One-and-done vs power users among period users (non-admin)
      db.query(
        `
        WITH period_users AS (
          SELECT r.user_id, COUNT(*)::int AS gens_period
          FROM acca_generator_runs r
          INNER JOIN users u ON u.id = r.user_id AND u.role IS DISTINCT FROM 'admin'
          WHERE r.created_at >= $1
          GROUP BY r.user_id
        ),
        lifetime AS (
          SELECT r.user_id, COUNT(*)::int AS gens_all
          FROM acca_generator_runs r
          INNER JOIN period_users pu ON pu.user_id = r.user_id
          GROUP BY r.user_id
        )
        SELECT
          COUNT(*)::int AS active_users,
          COUNT(*) FILTER (WHERE l.gens_all = 1)::int AS one_and_done,
          COUNT(*) FILTER (WHERE p.gens_period >= 5)::int AS power_users,
          COUNT(*) FILTER (WHERE p.gens_period BETWEEN 2 AND 4)::int AS returning_light
        FROM period_users p
        JOIN lifetime l ON l.user_id = p.user_id
        `,
        [start],
      ),
      // Funnel: opens → generate → publish → marketplace views/purchases
      db.query(
        `
        SELECT
          ${
            eventsTableReady
              ? `(
            SELECT COUNT(*)::int FROM acca_generator_events e
            WHERE e.event_type = 'tool_open' AND e.created_at >= $1
          )`
              : '0'
          } AS tool_opens,
          ${
            eventsTableReady
              ? `(
            SELECT COUNT(DISTINCT e.user_id)::int FROM acca_generator_events e
            WHERE e.event_type = 'tool_open' AND e.created_at >= $1 AND e.user_id IS NOT NULL
          )`
              : '0'
          } AS tool_open_users,
          (
            SELECT COUNT(*)::int FROM acca_generator_runs r WHERE r.created_at >= $1
          ) AS generations,
          (
            SELECT COUNT(*)::int FROM acca_generator_runs r
            WHERE r.created_at >= $1 AND r.published_ticket_id IS NOT NULL
          ) AS published,
          (
            SELECT COALESCE(SUM(pm.view_count), 0)::int
            FROM acca_generator_runs r
            JOIN pick_marketplace pm ON pm.accumulator_id = r.published_ticket_id
            WHERE r.created_at >= $1 AND r.published_ticket_id IS NOT NULL
          ) AS marketplace_views,
          (
            SELECT COUNT(*)::int
            FROM acca_generator_runs r
            JOIN user_purchased_picks upp ON upp.accumulator_id = r.published_ticket_id
            WHERE r.created_at >= $1 AND r.published_ticket_id IS NOT NULL
          ) AS marketplace_purchases
        `,
        [start],
      ),
      // Monetization pressure signals
      eventsTableReady
        ? db.query(
            `
            SELECT
              COUNT(*) FILTER (WHERE e.event_type = 'quota_hit')::int AS quota_hits,
              COUNT(DISTINCT e.user_id) FILTER (
                WHERE e.event_type = 'quota_hit' AND e.user_id IS NOT NULL
              )::int AS unique_quota_users,
              COUNT(*) FILTER (WHERE e.event_type = 'empty_pool')::int AS empty_pool_hits,
              COUNT(DISTINCT e.user_id) FILTER (
                WHERE e.event_type = 'empty_pool' AND e.user_id IS NOT NULL
              )::int AS unique_empty_pool_users
            FROM acca_generator_events e
            WHERE e.created_at >= $1
            `,
            [start],
          )
        : Promise.resolve([
            {
              quota_hits: 0,
              unique_quota_users: 0,
              empty_pool_hits: 0,
              unique_empty_pool_users: 0,
            },
          ]),
      // Quality of published Acca slips (settled only)
      db.query(
        `
        SELECT
          COUNT(*) FILTER (WHERE LOWER(t.result) IN ('won', 'lost'))::int AS settled,
          COUNT(*) FILTER (WHERE LOWER(t.result) = 'won')::int AS won,
          COUNT(*) FILTER (WHERE LOWER(t.result) = 'lost')::int AS lost,
          COUNT(*) FILTER (WHERE LOWER(t.result) = 'pending')::int AS pending,
          ROUND(AVG(r.combined_odds) FILTER (
            WHERE r.published_ticket_id IS NOT NULL
          )::numeric, 3) AS avg_published_odds
        FROM acca_generator_runs r
        LEFT JOIN accumulator_tickets t ON t.id = r.published_ticket_id
        WHERE r.created_at >= $1 AND r.published_ticket_id IS NOT NULL
        `,
        [start],
      ),
      // Who uses it: tipster role vs other non-admin
      db.query(
        `
        SELECT
          CASE
            WHEN u.role = 'tipster' THEN 'tipster'
            WHEN u.role = 'admin' THEN 'admin'
            ELSE 'user'
          END AS segment,
          COUNT(DISTINCT r.user_id)::int AS unique_users,
          COUNT(*)::int AS generations
        FROM acca_generator_runs r
        LEFT JOIN users u ON u.id = r.user_id
        WHERE r.created_at >= $1
        GROUP BY 1
        ORDER BY generations DESC
        `,
        [start],
      ),
    ]);

    const at = allTime[0] || {};
    const pr = period[0] || {};
    const ret = retentionRows[0] || {};
    const eng = engagementRows[0] || {};
    const fun = funnelRows[0] || {};
    const sig = signalRows[0] || {};
    const qual = qualityRows[0] || {};

    const periodGens = Number(pr.generations || 0);
    const periodUsers = Number(pr.unique_users || 0);
    const published = Number(pr.published || fun.published || 0);
    const toolOpens = Number(fun.tool_opens || 0);
    const settled = Number(qual.settled || 0);
    const won = Number(qual.won || 0);
    const eligibleD1 = Number(ret.eligible_d1 || 0);
    const eligibleD7 = Number(ret.eligible_d7 || 0);
    const returnedD1 = Number(ret.returned_d1 || 0);
    const returnedD7 = Number(ret.returned_d7 || 0);
    const activeNonAdmin = Number(eng.active_users || 0);

    return {
      days: windowDays,
      since: start.toISOString(),
      allTime: {
        generations: Number(at.generations || 0),
        uniqueUsers: Number(at.unique_users || 0),
        uniqueNonAdminUsers: Number(at.unique_non_admin_users || 0),
        nonAdminGenerations: Number(at.non_admin_generations || 0),
        published: Number(at.published || 0),
      },
      period: {
        generations: periodGens,
        uniqueUsers: periodUsers,
        uniqueNonAdminUsers: Number(pr.unique_non_admin_users || 0),
        nonAdminGenerations: Number(pr.non_admin_generations || 0),
        published,
        avgLegs: pr.avg_legs != null ? Number(pr.avg_legs) : null,
        avgCombinedOdds: pr.avg_combined_odds != null ? Number(pr.avg_combined_odds) : null,
        generationsPerUser:
          periodUsers > 0 ? Math.round((periodGens / periodUsers) * 10) / 10 : 0,
        publishRate: pct(published, periodGens),
      },
      retention: {
        newUsers: Number(ret.new_users || 0),
        returnedD1,
        eligibleD1,
        d1Rate: pct(returnedD1, eligibleD1),
        returnedD7,
        eligibleD7,
        d7Rate: pct(returnedD7, eligibleD7),
        oneAndDone: Number(eng.one_and_done || 0),
        powerUsers: Number(eng.power_users || 0),
        returningLight: Number(eng.returning_light || 0),
        activeNonAdminUsers: activeNonAdmin,
        oneAndDoneRate: pct(Number(eng.one_and_done || 0), activeNonAdmin),
        powerUserRate: pct(Number(eng.power_users || 0), activeNonAdmin),
      },
      funnel: {
        toolOpens,
        toolOpenUsers: Number(fun.tool_open_users || 0),
        generations: Number(fun.generations || periodGens),
        published,
        marketplaceViews: Number(fun.marketplace_views || 0),
        marketplacePurchases: Number(fun.marketplace_purchases || 0),
        openToGenerateRate: pct(Number(fun.generations || 0), toolOpens),
        generateToPublishRate: pct(published, Number(fun.generations || 0)),
        publishToPurchaseRate: pct(Number(fun.marketplace_purchases || 0), published),
      },
      monetizationSignals: {
        quotaHits: Number(sig.quota_hits || 0),
        uniqueQuotaUsers: Number(sig.unique_quota_users || 0),
        emptyPoolHits: Number(sig.empty_pool_hits || 0),
        uniqueEmptyPoolUsers: Number(sig.unique_empty_pool_users || 0),
        /** Strongest free-tier pay signal: share of active non-admins who hit the daily cap */
        quotaHitUserRate: pct(Number(sig.unique_quota_users || 0), activeNonAdmin),
      },
      quality: {
        publishedSettled: settled,
        won,
        lost: Number(qual.lost || 0),
        pending: Number(qual.pending || 0),
        winRate: pct(won, settled),
        avgPublishedOdds:
          qual.avg_published_odds != null ? Number(qual.avg_published_odds) : null,
      },
      segments: (segmentRows as Array<Record<string, unknown>>).map((r) => ({
        segment: String(r.segment || 'user'),
        uniqueUsers: Number(r.unique_users || 0),
        generations: Number(r.generations || 0),
      })),
      daily: (daily as Array<Record<string, unknown>>).map((r) => ({
        date: String(r.date),
        generations: Number(r.generations || 0),
        uniqueUsers: Number(r.unique_users || 0),
        published: Number(r.published || 0),
      })),
      byRisk: (byRisk as Array<Record<string, unknown>>).map((r) => ({
        riskLevel: String(r.risk_level || 'unknown'),
        generations: Number(r.generations || 0),
        uniqueUsers: Number(r.unique_users || 0),
      })),
      topUsers: (topUsers as Array<Record<string, unknown>>).map((r) => ({
        userId: Number(r.userId),
        username: String(r.username || ''),
        displayName: String(r.displayName || ''),
        role: String(r.role || 'user'),
        generations: Number(r.generations || 0),
        published: Number(r.published || 0),
        lastUsedAt: r.lastUsedAt ? new Date(String(r.lastUsedAt)).toISOString() : null,
      })),
      recent: (recent as Array<Record<string, unknown>>).map((r) => ({
        id: Number(r.id),
        userId: Number(r.userId),
        username: String(r.username || ''),
        riskLevel: String(r.riskLevel || 'unknown'),
        legs: Number(r.legs || 0),
        combinedOdds: r.combinedOdds != null ? Number(r.combinedOdds) : null,
        publishedTicketId: r.publishedTicketId != null ? Number(r.publishedTicketId) : null,
        createdAt: r.createdAt ? new Date(String(r.createdAt)).toISOString() : null,
      })),
    };
  }
}
