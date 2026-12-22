import { Controller, Get, Post, Patch, Delete, Param, Query, Body, UseGuards, ForbiddenException, NotFoundException, BadRequestException, ConflictException, HttpCode, Logger, ParseIntPipe, UsePipes, ValidationPipe, UploadedFile, UseInterceptors } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Throttle } from '@nestjs/throttler';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthService } from '../auth/auth.service';
import { Audited } from '../audit/audited.decorator';
import { AdminService } from './admin.service';
import { AnalyticsService } from './analytics.service';
import { MigrationRunnerService } from './migration-runner.service';
import { PredictionEngineService } from '../predictions/prediction-engine.service';
import { PredictionMarketplaceSyncService } from '../predictions/prediction-marketplace-sync.service';
import { ResultTrackerService } from '../predictions/result-tracker.service';
import { TipstersSetupService } from '../predictions/tipsters-setup.service';
import { AccaDeskSetupService } from '../acca-generator/acca-desk-setup.service';
import { AccaDeskPublisherService } from '../acca-generator/acca-desk-publisher.service';
import { VipTipsterSetupService } from '../acca-generator/vip-tipster-setup.service';
import { VipTipsterPublisherService } from '../acca-generator/vip-tipster-publisher.service';
import { RolloverDeskService } from '../acca-generator/rollover-desk.service';
import { accraDateStr, resolveDeskDayArg } from '../../config/acca-desk-slots';
import type { AccaDeskRunResult } from '../acca-generator/acca-desk-publisher.service';
import { NewsArticle, NewsCategory, normalizeNewsSport } from '../news/entities/news-article.entity';
import { NewsService } from '../news/news.service';
import { TransfersSyncService } from '../news/transfers-sync.service';
import { InjuriesSyncService } from '../news/injuries-sync.service';
import { NewsSyncProbeService } from '../news/news-sync-probe.service';
import { BasketballSyncService } from '../basketball/basketball-sync.service';
import { RugbySyncService } from '../rugby/rugby-sync.service';
import { MmaSyncService } from '../mma/mma-sync.service';
import { VolleyballSyncService } from '../volleyball/volleyball-sync.service';
import { HockeySyncService } from '../hockey/hockey-sync.service';
import { AmericanFootballSyncService } from '../american-football/american-football-sync.service';
import { TennisSyncService } from '../tennis/tennis-sync.service';
import { OddsApiSettlementService } from '../odds-api/odds-api-settlement.service';
import { SyncHealthService } from './sync-health.service';
import { GscHealthService } from './gsc-health.service';
import { ResourcesService } from '../resources/resources.service';
import { AdsService } from '../ads/ads.service';
import { AccumulatorsService } from '../accumulators/accumulators.service';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { MarketingCampaignService } from '../email/marketing-campaign.service';
import { TelegramChannelService } from '../telegram/telegram-channel.service';
import { TelegramVipService } from '../telegram/telegram-vip.service';
import { UpdateApiSportsKeyDto, TestApiSportsConnectionDto } from './dto/api-sports.dto';
import { SyncStatus } from '../fixtures/entities/sync-status.entity';
import { SyncLockService } from '../fixtures/sync-lock.service';

@Controller('admin')
@UseGuards(JwtAuthGuard)
@Throttle({ default: { limit: 120, ttl: 60000 } })
export class AdminController {
  private readonly logger = new Logger(AdminController.name);

  constructor(
    private readonly adminService: AdminService,
    private readonly authService: AuthService,
    private readonly usersService: UsersService,
    private readonly analyticsService: AnalyticsService,
    private readonly migrationRunner: MigrationRunnerService,
    private readonly predictionEngine: PredictionEngineService,
    private readonly predictionMarketplaceSync: PredictionMarketplaceSyncService,
    private readonly resultTracker: ResultTrackerService,
    private readonly tipstersSetup: TipstersSetupService,
    private readonly accaDeskSetup: AccaDeskSetupService,
    private readonly accaDeskPublisher: AccaDeskPublisherService,
    private readonly vipTipsterSetup: VipTipsterSetupService,
    private readonly vipTipsterPublisher: VipTipsterPublisherService,
    private readonly rolloverDesk: RolloverDeskService,
    private readonly newsService: NewsService,
    private readonly transfersSyncService: TransfersSyncService,
    private readonly injuriesSyncService: InjuriesSyncService,
    private readonly newsSyncProbeService: NewsSyncProbeService,
    private readonly basketballSyncService: BasketballSyncService,
    private readonly rugbySyncService: RugbySyncService,
    private readonly mmaSyncService: MmaSyncService,
    private readonly volleyballSyncService: VolleyballSyncService,
    private readonly hockeySyncService: HockeySyncService,
    private readonly americanFootballSyncService: AmericanFootballSyncService,
    private readonly tennisSyncService: TennisSyncService,
    private readonly oddsApiSettlementService: OddsApiSettlementService,
    private readonly syncHealthService: SyncHealthService,
    private readonly gscHealthService: GscHealthService,
    private readonly resourcesService: ResourcesService,
    private readonly adsService: AdsService,
    private readonly accumulatorsService: AccumulatorsService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly marketingCampaigns: MarketingCampaignService,
    private readonly telegramChannel: TelegramChannelService,
    private readonly telegramVip: TelegramVipService,
    private readonly dataSource: DataSource,
    private readonly syncLock: SyncLockService,
    @InjectRepository(SyncStatus)
    private readonly syncStatusRepo: Repository<SyncStatus>,
  ) { }

  @Get('stats')
  async getStats(@CurrentUser() user: User) {
    if (user.role !== 'admin') {
      throw new ForbiddenException('Admin access required');
    }
    return this.adminService.getStats();
  }

  @Get('marketplace')
  async getMarketplace(
    @CurrentUser() user: User,
    @Query('priceFilter') priceFilter?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const priceFilterVal =
      priceFilter === 'free' || priceFilter === 'paid' || priceFilter === 'sold' ? priceFilter : undefined;
    return this.adminService.getMarketplace({ priceFilter: priceFilterVal });
  }

  @Get('marketplace/diagnostic')
  async getMarketplaceDiagnostic(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.accumulatorsService.getMarketplaceDiagnostic();
  }

  @Get('marketplace/tipsters')
  async getMarketplaceTipsters(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.accumulatorsService.getMarketplaceTipsters();
  }

  @Get('pick-comments')
  async listPickComments(
    @CurrentUser() user: User,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('accumulatorId') accumulatorId?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const limitVal = limit != null ? parseInt(limit, 10) : undefined;
    const offsetVal = offset != null ? parseInt(offset, 10) : undefined;
    const accId =
      accumulatorId != null && accumulatorId !== '' ? parseInt(accumulatorId, 10) : undefined;
    return this.accumulatorsService.adminListPickComments({
      limit: Number.isFinite(limitVal) ? limitVal : undefined,
      offset: Number.isFinite(offsetVal) ? offsetVal : undefined,
      accumulatorId: Number.isFinite(accId) ? accId : undefined,
    });
  }

  @Audited('comment_deleted', 'pick_comment')
  @Delete('pick-comments/:commentId')
  async deletePickComment(
    @CurrentUser() user: User,
    @Param('commentId', ParseIntPipe) commentId: number,
    @Query('accumulatorId', ParseIntPipe) accumulatorId: number,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.accumulatorsService.deletePickComment(user.id, accumulatorId, commentId, true);
  }

  @Get('subscriptions/tipsters')
  async getAdminSubscriptionTipsters(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.subscriptionsService.listAdminSubscriptionTipsters();
  }

  @Get('subscriptions')
  async listAdminSubscriptions(
    @CurrentUser() user: User,
    @Query('status') status?: string,
    @Query('tipsterUserId') tipsterUserIdRaw?: string,
    @Query('subscriberUserId') subscriberUserIdRaw?: string,
    @Query('tipsterKind') tipsterKind?: string,
    @Query('createdFrom') createdFrom?: string,
    @Query('createdTo') createdTo?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const tipsterUserId =
      tipsterUserIdRaw != null && tipsterUserIdRaw !== ''
        ? parseInt(tipsterUserIdRaw, 10)
        : undefined;
    const subscriberUserId =
      subscriberUserIdRaw != null && subscriberUserIdRaw !== ''
        ? parseInt(subscriberUserIdRaw, 10)
        : undefined;
    const kind =
      tipsterKind === 'human' || tipsterKind === 'ai' ? (tipsterKind as 'human' | 'ai') : 'all';
    return this.subscriptionsService.listAdminSubscriptions({
      status: status || undefined,
      tipsterUserId: tipsterUserId != null && !Number.isNaN(tipsterUserId) ? tipsterUserId : undefined,
      subscriberUserId:
        subscriberUserId != null && !Number.isNaN(subscriberUserId) ? subscriberUserId : undefined,
      tipsterKind: kind,
      createdFrom: createdFrom || undefined,
      createdTo: createdTo || undefined,
    });
  }

  /** Remove a package from the public VIP catalog (sets status inactive). Must be registered before DELETE subscriptions/:id. */
  @Audited('subscription_package_deactivated', 'subscription_package')
  @Delete('subscriptions/packages/:packageId')
  async adminDeactivateSubscriptionPackage(
    @CurrentUser() user: User,
    @Param('packageId', ParseIntPipe) packageId: number,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.subscriptionsService.adminDeactivateSubscriptionPackage(packageId);
  }

  /** Remove all VIP subscription rows for one user (refunds held escrow per row). */
  @Audited('subscriptions_revoked_all', 'user')
  @Post('subscriptions/revoke-all-for-subscriber')
  async adminRevokeAllSubscriptionsForSubscriber(
    @CurrentUser() user: User,
    @Body() body: { subscriberUserId?: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const raw = body?.subscriberUserId;
    if (raw == null || !Number.isFinite(Number(raw)) || Number(raw) <= 0) {
      throw new BadRequestException('subscriberUserId must be a positive number');
    }
    return this.subscriptionsService.adminRevokeAllSubscriptionsForSubscriber(Number(raw));
  }

  @Audited('subscription_deleted', 'subscription')
  @Delete('subscriptions/:id')
  async adminDeleteSubscription(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.subscriptionsService.adminDeleteSubscription(id);
  }

  @Post('setup/ai-tipsters')
  async initializeAiTipsters(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.tipstersSetup.initializeAiTipsters();
  }

  @Post('setup/acca-desk-tipsters')
  async initializeAccaDeskTipsters(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.accaDeskSetup.initializeAccaDeskTipsters();
  }

  /**
   * Start Acca Desk publish and return immediately.
   * A full roster pass posts many slips and outlives the proxy timeout.
   * A dropped response has no CORS header, so the browser reports a CORS failure
   * and the admin page never shows the slips that did publish.
   */
  @Post('acca-desk/run-daily')
  @HttpCode(202)
  async runAccaDeskDaily(
    @CurrentUser() user: User,
    @Body() body?: { deskDay?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const tz = process.env.PREDICTION_TIMEZONE || 'Africa/Accra';
    let deskDayStr: string;
    try {
      ({ deskDayStr } = resolveDeskDayArg(body?.deskDay, tz));
    } catch (err: unknown) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid deskDay');
    }
    if (!(await this.syncLock.tryStartSync('acca_desk'))) {
      throw new ConflictException('Acca Desk publish is already running. Refresh in a minute.');
    }
    const trackEarly = deskDayStr > accraDateStr(new Date(), tz);
    void this.finishAccaDeskRun(deskDayStr, trackEarly);
    return {
      started: true,
      deskDay: deskDayStr,
      message: trackEarly
        ? `Tomorrow’s early publish started for ${deskDayStr}. This page refreshes as slips land.`
        : `Catch-up started for ${deskDayStr}. This page refreshes as slips land.`,
    };
  }

  private async finishAccaDeskRun(deskDayStr: string, trackEarly: boolean): Promise<void> {
    let result: AccaDeskRunResult | null = null;
    let failure: string | null = null;
    try {
      result = await this.accaDeskPublisher.runDaily({
        ensureSetup: true,
        deskDayStr,
        alreadyLocked: true,
      });
    } catch (err: unknown) {
      failure = err instanceof Error ? err.message : String(err);
      this.logger.error(`Acca Desk manual deskDay=${deskDayStr} failed: ${failure}`);
    }
    const published = result?.published ?? 0;
    const summary = result
      ? `published=${result.published} already=${result.skippedAlreadyPosted} empty=${result.skippedEmptyPool} errors=${result.errors}`
      : failure;
    const status =
      failure || (result != null && result.errors > 0 && published === 0) ? 'error' : 'success';
    const row = {
      status,
      lastSyncAt: new Date(),
      lastSyncCount: published,
      lastError: failure || (result != null && result.errors > 0 ? summary : null),
    };
    await this.syncStatusRepo.upsert({ syncType: 'acca_desk', ...row }, ['syncType']);
    if (trackEarly) {
      await this.syncStatusRepo.upsert({ syncType: 'acca_desk_early', ...row }, ['syncType']);
    }
    if (result) {
      this.logger.log(`Acca Desk manual deskDay=${deskDayStr}: ${summary}`);
    }
  }

  @Get('acca-desk/overview')
  async getAccaDeskOverview(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.accaDeskPublisher.getOverview();
  }

  /** @deprecated Prefer setup/sure-two-fold — free Sure · Two-Fold desk (not AccaSure1X2 VIP). */
  @Post('setup/vip-tipster')
  async initializeVipTipster(@CurrentUser() user: User) {
    return this.initializeSureTwoFold(user);
  }

  @Post('setup/sure-two-fold')
  async initializeSureTwoFold(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.vipTipsterSetup.initializeVipTipster();
  }

  /** @deprecated Prefer sure-two-fold/run-daily */
  @Post('vip-tipster/run-daily')
  async runVipTipsterDaily(
    @CurrentUser() user: User,
    @Body() body?: { deskDay?: string },
  ) {
    return this.runSureTwoFoldDaily(user, body);
  }

  /** Manual free Sure · Two-Fold publish. Body `{ deskDay?: 'today' | 'tomorrow' | YYYY-MM-DD }`. */
  @Post('sure-two-fold/run-daily')
  async runSureTwoFoldDaily(
    @CurrentUser() user: User,
    @Body() body?: { deskDay?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const tz = process.env.PREDICTION_TIMEZONE || 'Africa/Accra';
    let deskDayStr: string;
    try {
      ({ deskDayStr } = resolveDeskDayArg(body?.deskDay, tz));
    } catch (err: unknown) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid deskDay');
    }
    return this.vipTipsterPublisher.runDaily({
      ensureSetup: true,
      deskDayStr,
    });
  }

  /** @deprecated Prefer sure-two-fold/overview */
  @Get('vip-tipster/overview')
  async getVipTipsterOverview(@CurrentUser() user: User) {
    return this.getSureTwoFoldOverview(user);
  }

  @Get('sure-two-fold/overview')
  async getSureTwoFoldOverview(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.vipTipsterPublisher.getOverview();
  }

  /** @deprecated Prefer telegram/vip/repost-coupon/:id */
  @Post('vip-tipster/tickets/:id/repost-telegram')
  async repostVipTipsterTelegram(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.repostAccaSureVipTelegram(user, id);
  }

  /** Re-post an AccaSure1X2 VIP coupon to VIP Telegram (not free Sure · Two-Fold). */
  @Post('telegram/vip/repost-coupon/:id')
  async repostAccaSureVipTelegram(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramVip.repostHouseVipCoupon(id);
    if (!result.ok) {
      if (result.error === 'not_found') throw new NotFoundException('Coupon not found');
      if (result.error === 'not_vip_coupon') {
        throw new BadRequestException('That coupon is not an AccaSure1X2 VIP slip');
      }
      if (result.error === 'not_configured') {
        throw new BadRequestException('VIP Telegram is not configured');
      }
      throw new BadRequestException(result.error || 'Telegram resend failed');
    }
    return result;
  }

  @Get('rollover')
  async getRolloverAdmin(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.rolloverDesk.getAdminState();
  }

  @Post('rollover/sync')
  async syncRolloverAdmin(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.rolloverDesk.syncNow();
  }

  /** Publish AccaSure1X2, the rollover owner. Body `{ slotKey?: 'early' | 'afternoon' | 'evening' | 'midnight', deskDay?: string }`. */
  @Audited('rollover_published', 'rollover')
  @Post('rollover/publish')
  async publishRolloverOwner(
    @CurrentUser() user: User,
    @Body() body?: { slotKey?: string; deskDay?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const raw = body?.slotKey?.trim().toLowerCase();
    const slotKey =
      raw === 'early' || raw === 'afternoon' || raw === 'evening' || raw === 'midnight'
        ? raw
        : undefined;
    if (raw && !slotKey) {
      throw new BadRequestException('slotKey must be early, afternoon, evening, or midnight');
    }
    const tz = process.env.PREDICTION_TIMEZONE || 'Africa/Accra';
    let deskDayStr: string;
    try {
      ({ deskDayStr } = resolveDeskDayArg(body?.deskDay, tz));
    } catch (err: unknown) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid deskDay');
    }
    return this.accaDeskPublisher.publishRolloverOwner({ slotKey, deskDayStr, ensureSetup: true });
  }

  /** Attach a specific AccaSure1X2 `{ ticketId }`, or earliest eligible pending 2-fold.
   * `{ asNextDay: true }` attaches a later slot as the next plan day on the same calendar date.
   * VIP publish also auto-attaches; this is the manual override. */
  @Audited('rollover_ticket_attached', 'rollover')
  @Post('rollover/attach')
  async attachRolloverAdmin(
    @CurrentUser() user: User,
    @Body() body?: { ticketId?: number; asNextDay?: boolean },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const ticketId = body?.ticketId != null ? Number(body.ticketId) : undefined;
    if (ticketId != null && (!Number.isInteger(ticketId) || ticketId <= 0)) {
      throw new BadRequestException('ticketId must be a positive integer');
    }
    return this.rolloverDesk.adminAttach({ ticketId, asNextDay: !!body?.asNextDay });
  }

  @Audited('rollover_settings_update', 'settings')
  @Post('rollover/settings')
  async updateRolloverSettings(
    @CurrentUser() user: User,
    @Body() body?: { campaignStakeGhs?: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const campaignStakeGhs = Number(body?.campaignStakeGhs);
    if (!Number.isFinite(campaignStakeGhs)) {
      throw new BadRequestException('campaignStakeGhs is required');
    }
    return this.rolloverDesk.updateCampaignStake(campaignStakeGhs);
  }

  @Audited('rollover_reset', 'rollover')
  @Post('rollover/reset')
  async resetRolloverAdmin(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.rolloverDesk.resetCampaign();
  }

  @Audited('rollover_stats_cleared', 'rollover')
  @Post('rollover/clear-stats')
  async clearRolloverStatsAdmin(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.rolloverDesk.clearArchiveStats();
  }

  @Get('ai-tipsters/subscription-packages')
  async getAiTipsterPackages(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.subscriptionsService.getAdminAiPackages();
  }

  @Audited('ai_package_update', 'subscription_package')
  @Patch('ai-tipsters/subscription-packages/:id')
  async updateAiTipsterPackage(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      name?: string;
      price?: number;
      durationDays?: number;
      status?: 'active' | 'inactive';
    },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (body.name !== undefined && (!body.name || !body.name.trim())) {
      throw new BadRequestException('name cannot be empty');
    }
    if (body.price !== undefined && (!Number.isFinite(Number(body.price)) || Number(body.price) <= 0)) {
      throw new BadRequestException('price must be greater than 0');
    }
    if (
      body.durationDays !== undefined &&
      (!Number.isFinite(Number(body.durationDays)) || Number(body.durationDays) < 1 || Number(body.durationDays) > 365)
    ) {
      throw new BadRequestException('durationDays must be between 1 and 365');
    }
    if (body.status !== undefined && !['active', 'inactive'].includes(body.status)) {
      throw new BadRequestException("status must be 'active' or 'inactive'");
    }
    return this.subscriptionsService.updatePackageByAdmin(id, {
      name: body.name?.trim(),
      price: body.price !== undefined ? Number(body.price) : undefined,
      durationDays: body.durationDays !== undefined ? Number(body.durationDays) : undefined,
      status: body.status,
    });
  }

  @Audited('ai_package_bulk_status', 'subscription_package')
  @Patch('ai-tipsters/subscription-packages/bulk/status')
  async bulkSetAiTipsterPackageStatus(
    @CurrentUser() user: User,
    @Body() body: { status: 'active' | 'inactive' },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (!body?.status || !['active', 'inactive'].includes(body.status)) {
      throw new BadRequestException("status must be 'active' or 'inactive'");
    }
    return this.subscriptionsService.setAllAiPackageStatuses(body.status);
  }

  @Post('predictions/sync-to-marketplace')
  async syncPredictionsToMarketplace(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.predictionMarketplaceSync.syncAllPendingToMarketplace();
  }

  @Post('predictions/fix-marketplace')
  async fixMarketplaceTitlesAndDedupe(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.predictionMarketplaceSync.fixMarketplaceTitlesAndDedupe();
  }

  @Get('settlement/diagnostic')
  async getSettlementDiagnostic(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getSettlementDiagnostic();
  }

  /** Past kickoff fixtures with pending picks but missing FT scores (API lag) — for manual settle UI. */
  @Get('settlement/stuck-fixtures')
  async getStuckSettlementFixtures(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.listStuckSettlementFixtures();
  }

  /** Batch FT scores by apiId/fixtureId, then run settlement once (API-Sports lag). */
  @Audited('settlement_apply_scores', 'settlement')
  @Post('settlement/apply-scores')
  async applyFixtureScoresAndSettle(
    @CurrentUser() user: User,
    @Body()
    body: {
      fixtures?: Array<{
        apiId?: number;
        fixtureId?: number;
        homeScore: number;
        awayScore: number;
        htHomeScore?: number | null;
        htAwayScore?: number | null;
      }>;
    },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.applyFixtureScoresAndSettle(body?.fixtures ?? []);
  }

  @Audited('settlement_run', 'settlement')
  @Post('settlement/run')
  async runSettlement(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.runSettlement();
  }

  /** Re-grade already-settled picks vs current DB scores; adjusts wallets when coupon outcome flips (wrong score / API issues). */
  @Audited('settlement_reconcile', 'settlement')
  @Post('settlement/reconcile')
  async runSettlementReconcile(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.runSettlementReconcile();
  }

  /** Manually settle a sport event (e.g. when Odds API doesn't return it — matches >3 days old) */
  @Audited('sport_event_manual_settle', 'sport_event')
  @Post('sport-events/:id/settle')
  async manuallySettleEvent(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { homeScore: number; awayScore: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const homeScore = Number(body?.homeScore);
    const awayScore = Number(body?.awayScore);
    if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore) || homeScore < 0 || awayScore < 0) {
      throw new BadRequestException('homeScore and awayScore must be non-negative numbers');
    }
    return this.adminService.manuallySettleSportEvent(id, homeScore, awayScore);
  }

  /** Settle by API-Sports fixture id when the match is not on the upcoming fixtures list. */
  @Audited('fixture_manual_settle', 'fixture')
  @Post('fixtures/by-api/:apiId/settle')
  async manuallySettleFixtureByApiId(
    @CurrentUser() user: User,
    @Param('apiId', ParseIntPipe) apiId: number,
    @Body()
    body: {
      homeScore: number;
      awayScore: number;
      htHomeScore?: number | null;
      htAwayScore?: number | null;
    },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const homeScore = Number(body?.homeScore);
    const awayScore = Number(body?.awayScore);
    if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore) || homeScore < 0 || awayScore < 0) {
      throw new BadRequestException('homeScore and awayScore must be non-negative numbers');
    }
    const htHome = body?.htHomeScore == null ? undefined : Number(body.htHomeScore);
    const htAway = body?.htAwayScore == null ? undefined : Number(body.htAwayScore);
    if (
      (htHome != null && (!Number.isFinite(htHome) || htHome < 0)) ||
      (htAway != null && (!Number.isFinite(htAway) || htAway < 0))
    ) {
      throw new BadRequestException('htHomeScore and htAwayScore must be non-negative numbers when set');
    }
    return this.adminService.manuallySettleFixtureByApiId(apiId, homeScore, awayScore, {
      htHomeScore: htHome,
      htAwayScore: htAway,
    });
  }

  /**
   * Manually settle a football fixture when API-Sports lags (still NS / null goals after FT).
   * Body: { homeScore, awayScore, htHomeScore?, htAwayScore? }
   */
  @Audited('fixture_manual_settle', 'fixture')
  @Post('fixtures/:id/settle')
  async manuallySettleFixture(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      homeScore: number;
      awayScore: number;
      htHomeScore?: number | null;
      htAwayScore?: number | null;
    },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const homeScore = Number(body?.homeScore);
    const awayScore = Number(body?.awayScore);
    if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore) || homeScore < 0 || awayScore < 0) {
      throw new BadRequestException('homeScore and awayScore must be non-negative numbers');
    }
    const htHome = body?.htHomeScore == null ? undefined : Number(body.htHomeScore);
    const htAway = body?.htAwayScore == null ? undefined : Number(body.htAwayScore);
    if (
      (htHome != null && (!Number.isFinite(htHome) || htHome < 0)) ||
      (htAway != null && (!Number.isFinite(htAway) || htAway < 0))
    ) {
      throw new BadRequestException('htHomeScore and htAwayScore must be non-negative numbers when set');
    }
    return this.adminService.manuallySettleFixture(id, homeScore, awayScore, {
      htHomeScore: htHome,
      htAwayScore: htAway,
    });
  }

  /**
   * Start generation and return immediately.
   * The run calls API-Football once per fixture and often exceeds the proxy timeout.
   * A dropped response has no CORS header, so the browser reports a CORS failure.
   */
  @Post('predictions/generate')
  @HttpCode(202)
  async generateAiPredictions(
    @CurrentUser() user: User,
    @Query('date') date?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (!(await this.syncLock.tryStartSync('predictions'))) {
      throw new ConflictException(
        'Prediction generation is already running. Refresh the logs in a minute.',
      );
    }
    const adminLabel = user.email || user.username;
    void this.runPredictionGeneration(date, adminLabel);
    return {
      started: true,
      date: date || null,
      message:
        'Prediction generation started. It can take a few minutes. The logs on this page update when it finishes.',
    };
  }

  private async runPredictionGeneration(date: string | undefined, adminLabel: string): Promise<void> {
    try {
      const result = await this.predictionEngine.runNow(date || undefined);
      try {
        await this.dataSource.query(
          `INSERT INTO admin_actions (action_type, entity_type, admin_user, notes) VALUES ($1, $2, $3, $4)`,
          ['generate_predictions', 'system', adminLabel, `Generated ${result.count} predictions`],
        );
      } catch {
        // admin_actions table may not exist yet
      }
      try {
        await this.predictionMarketplaceSync.syncAllPendingToMarketplace();
      } catch (e) {
        this.logger.warn(`Marketplace sync failed after generation: ${e}`);
      }
      await this.syncStatusRepo.upsert(
        {
          syncType: 'predictions',
          status: 'success',
          lastSyncAt: new Date(),
          lastSyncCount: result.count,
          lastError: null,
        },
        ['syncType'],
      );
      this.logger.log(`Background prediction generation finished: ${result.count} predictions`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Background prediction generation failed: ${message}`);
      await this.syncStatusRepo.upsert(
        {
          syncType: 'predictions',
          status: 'error',
          lastError: message,
        },
        ['syncType'],
      );
    }
  }

  @Post('news/sync')
  async syncNews(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.transfersSyncService.sync();
  }

  @Post('news/sync/injuries')
  async syncInjuries(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.injuriesSyncService.sync();
  }

  @Post('news/sync/probe')
  async probeNewsSync(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.newsSyncProbeService.probe();
  }

  @Post('sport-sync/all')
  async syncAllSports(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const results: Record<string, { success: boolean; count?: number; error?: string }> = {};
    const sports = [
      { key: 'basketball', fn: () => this.basketballSyncService.sync() },
      { key: 'rugby', fn: () => this.rugbySyncService.sync() },
      { key: 'mma', fn: () => this.mmaSyncService.sync() },
      { key: 'volleyball', fn: () => this.volleyballSyncService.sync() },
      { key: 'hockey', fn: () => this.hockeySyncService.sync() },
      { key: 'american-football', fn: () => this.americanFootballSyncService.sync() },
      { key: 'tennis', fn: () => this.tennisSyncService.sync() },
    ];
    for (const { key, fn } of sports) {
      try {
        const res = await fn();
        const count = (res as any)?.games ?? (res as any)?.synced ?? (res as any)?.count ?? (res as any)?.odds ?? 0;
        results[key] = { success: true, count };
      } catch (err: any) {
        results[key] = { success: false, error: err?.message ?? 'Unknown error' };
      }
    }
    return { results };
  }

  @Post('sport-sync/basketball')
  async syncBasketball(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.basketballSyncService.sync();
  }

  @Post('sport-sync/rugby')
  async syncRugby(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.rugbySyncService.sync();
  }

  @Post('sport-sync/mma')
  async syncMma(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.mmaSyncService.sync();
  }

  @Post('sport-sync/volleyball')
  async syncVolleyball(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.volleyballSyncService.sync();
  }

  @Post('sport-sync/hockey')
  async syncHockey(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.hockeySyncService.sync();
  }

  @Post('sport-sync/american-football')
  async syncAmericanFootball(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.americanFootballSyncService.sync();
  }

  @Post('sport-sync/tennis')
  async syncTennis(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.tennisSyncService.sync();
  }

  @Post('sport-sync/results')
  async syncSportResults(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.oddsApiSettlementService.syncResults();
  }

  @Get('sport-sync/health')
  async getSyncHealth(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.syncHealthService.getStatus();
  }

  @Get('seo/gsc-health')
  async getGscHealth(@CurrentUser() user: User, @Query('refresh') refresh?: string) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (refresh === '1' || refresh === 'true') {
      return this.gscHealthService.runCheck(true);
    }
    const cached = this.gscHealthService.getLastReport();
    if (cached) return cached;
    return this.gscHealthService.runCheck(true);
  }

  @Post('seo/gsc-health/run')
  @HttpCode(200)
  async runGscHealth(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.gscHealthService.runCheck(true);
  }

  @Get('sports/events')
  async getSportEventsForAdmin(
    @CurrentUser() user: User,
    @Query('sport') sport: string,
    @Query('days') days?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const sportKey = (sport || 'basketball').replace(/-/g, '_');
    const daysNum = Math.min(parseInt(days || '14', 10) || 14, 30);
    return this.adminService.getSportEventsForAdmin(sportKey, daysNum);
  }

  @Get('predictions/today')
  async getTodaysPredictionsWithPrices(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getTodaysPredictionsWithPrices();
  }

  @Get('predictions/generation-logs')
  async getGenerationLogs(
    @CurrentUser() user: User,
    @Query('limit') limit?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    try {
      const rows = await this.dataSource.query(
        `SELECT * FROM generation_logs ORDER BY created_at DESC LIMIT $1`,
        [Math.min(parseInt(limit || '50', 10) || 50, 100)],
      );
      return { logs: rows };
    } catch {
      return { logs: [] };
    }
  }

  @Audited('prediction_price_change', 'prediction')
  @Patch('predictions/:id/price')
  async setPredictionPrice(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { price: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.setPredictionMarketplacePrice(id, Number(body.price ?? 0));
  }

  @Post('predictions/update-leaderboard')
  async updateLeaderboard(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.resultTracker.updateLeaderboardNow();
  }

  @Post('predictions/daily-snapshot')
  async takeDailySnapshot(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.resultTracker.takePerformanceSnapshot();
  }

  @Get('users')
  async getUsers(
    @CurrentUser() user: User,
    @Query('role') role?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getUsers({
      role,
      status,
      search,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Patch('users/:id')
  async updateUser(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { role?: string; status?: string; avatar?: string | null },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.updateUser(user.id, id, body);
  }

  @Delete('users/:id')
  async deleteUser(@CurrentUser() admin: User, @Param('id', ParseIntPipe) id: number) {
    if (admin.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.deleteUser(admin.id, id);
  }

  @Post('users/:id/avatar')
  @UseInterceptors(FileInterceptor('avatar', {
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
      if (allowed.includes(file.mimetype)) cb(null, true);
      else cb(new Error('Invalid file type.'), false);
    },
  }))
  async uploadUserAvatar(
    @CurrentUser() admin: User,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (admin.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.usersService.uploadAvatar(id, file);
  }

  @Get('tipster-requests')
  async getTipsterRequests(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getTipsterRequests();
  }

  @Audited('tipster_approved', 'user')
  @Post('users/:id/approve-tipster')
  async approveTipster(@CurrentUser() admin: User, @Param('id', ParseIntPipe) id: number) {
    if (admin.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.approveTipsterRequest(id, admin.id);
  }

  @Audited('tipster_rejected', 'user')
  @Post('users/:id/reject-tipster')
  async rejectTipster(@CurrentUser() admin: User, @Param('id', ParseIntPipe) id: number) {
    if (admin.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.rejectTipsterRequest(id, admin.id);
  }

  @Audited('user_logout_all', 'user')
  @Post('users/:id/logout-all')
  async logoutUserAllDevices(@CurrentUser() admin: User, @Param('id', ParseIntPipe) id: number) {
    if (admin.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.authService.logoutAllForUser(id);
  }

  @Audited('user_impersonated', 'user')
  @Post('users/:id/impersonate')
  async impersonateUser(@CurrentUser() admin: User, @Param('id', ParseIntPipe) userId: number) {
    if (admin.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.impersonateUser(userId, admin.id);
  }

  @Get('escrow')
  async getEscrow(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getEscrow();
  }

  @Get('wallets')
  async getWallets(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getWallets();
  }

  @Get('wallet-transactions')
  async getWalletTransactions(
    @CurrentUser() user: User,
    @Query('userId') userId?: string,
    @Query('type') type?: string,
    @Query('limit') limit?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getWalletTransactions({
      userId: userId ? parseInt(userId, 10) : undefined,
      type,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('migrations/status')
  async getMigrationsStatus(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.migrationRunner.getStatus();
  }

  @Audited('migrations_mark_applied', 'system')
  @Post('migrations/mark-all-applied')
  async markMigrationsApplied(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.migrationRunner.markAllAsApplied();
  }

  @Audited('migrations_run', 'system')
  @Post('migrations/run')
  async runMigrations(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.migrationRunner.runPending();
    return {
      applied: result.applied,
      skipped: result.skipped,
      errors: result.errors,
      message:
        result.errors.length > 0
          ? `Stopped with errors: ${result.errors.join('; ')}`
          : result.applied.length > 0
            ? `Applied ${result.applied.length} migration(s): ${result.applied.join(', ')}`
            : 'No pending migrations.',
    };
  }

  @Get('settings')
  async getSettings(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getSettings();
  }

  @Audited('settings_api_sports_key', 'settings')
  @Patch('settings/api-sports')
  async updateApiSportsKey(
    @CurrentUser() user: User,
    @Body() body: any,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    // Extract apiKey from body - handle both DTO and raw body formats
    const apiKey = body?.apiKey;
    if (!apiKey || typeof apiKey !== 'string') {
      throw new BadRequestException('API key is required');
    }
    return this.adminService.updateApiSportsKey(apiKey.trim());
  }

  @Post('settings/api-sports/test')
  async testApiSportsConnection(
    @CurrentUser() user: User,
    @Body() body: any,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    // Extract apiKey from body - handle both DTO and raw body formats
    const apiKey = body?.apiKey;
    return this.adminService.testApiSportsConnection(apiKey);
  }

  @Get('settings/api-sports/usage')
  async getApiSportsUsage(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getApiSportsUsage();
  }

  @Audited('settings_minimum_roi', 'settings')
  @Patch('settings/minimum-roi')
  async updateMinimumROI(
    @CurrentUser() user: User,
    @Body() body: { minimumROI: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (body?.minimumROI === undefined || body?.minimumROI === null || typeof body.minimumROI !== 'number' || Number.isNaN(body.minimumROI)) {
      throw new BadRequestException('Minimum ROI is required');
    }
    return this.adminService.updateMinimumROI(body.minimumROI);
  }

  @Audited('settings_minimum_win_rate', 'settings')
  @Patch('settings/minimum-win-rate')
  async updateMinimumWinRate(
    @CurrentUser() user: User,
    @Body() body: { minimumWinRate: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (body?.minimumWinRate === undefined || body?.minimumWinRate === null || typeof body.minimumWinRate !== 'number' || Number.isNaN(body.minimumWinRate)) {
      throw new BadRequestException('minimumWinRate (number 0–100) is required');
    }
    return this.adminService.updateMinimumWinRate(body.minimumWinRate);
  }

  @Audited('settings_max_coupons_per_day', 'settings')
  @Patch('settings/max-coupons-per-day')
  async updateMaxCouponsPerDay(
    @CurrentUser() user: User,
    @Body() body: { maxCouponsPerDay: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (body?.maxCouponsPerDay === undefined || body?.maxCouponsPerDay === null || typeof body.maxCouponsPerDay !== 'number' || Number.isNaN(body.maxCouponsPerDay)) {
      throw new BadRequestException('maxCouponsPerDay (number 0–500, 0 = unlimited) is required');
    }
    return this.adminService.updateMaxCouponsPerDay(body.maxCouponsPerDay);
  }

  @Audited('settings_ai_max_coupons_per_day', 'settings')
  @Patch('settings/ai-max-coupons-per-day')
  async updateAiMaxCouponsPerDay(
    @Body() body: { aiMaxCouponsPerDay: number },
  ) {
    if (
      body?.aiMaxCouponsPerDay === undefined ||
      body?.aiMaxCouponsPerDay === null ||
      typeof body.aiMaxCouponsPerDay !== 'number' ||
      Number.isNaN(body.aiMaxCouponsPerDay)
    ) {
      throw new BadRequestException('aiMaxCouponsPerDay (number 1–50) is required');
    }
    return this.adminService.updateAiMaxCouponsPerDay(body.aiMaxCouponsPerDay);
  }

  @Audited('settings_acca_generator', 'settings')
  @Patch('settings/acca-generator')
  async updateAccaGeneratorSettings(
    @CurrentUser() user: User,
    @Body()
    body: {
      enabled?: boolean;
      minLegs?: number;
      maxLegs?: number;
      dailyGenerations?: number;
    },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('Request body is required');
    }
    return this.adminService.updateAccaGeneratorSettings(body);
  }

  @Audited('settings_ai_coupon_price', 'settings')
  @Patch('settings/ai-marketplace-coupon-price')
  async updateAiMarketplaceCouponPrice(
    @CurrentUser() user: User,
    @Body() body: { aiMarketplaceCouponPrice: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (
      body?.aiMarketplaceCouponPrice === undefined ||
      body?.aiMarketplaceCouponPrice === null ||
      typeof body.aiMarketplaceCouponPrice !== 'number' ||
      Number.isNaN(body.aiMarketplaceCouponPrice)
    ) {
      throw new BadRequestException('aiMarketplaceCouponPrice (number 0–10000 GHS, 0 = AI picks always free) is required');
    }
    return this.adminService.updateAiMarketplaceCouponPrice(body.aiMarketplaceCouponPrice);
  }

  @Audited('settings_commission_rate', 'settings')
  @Patch('settings/commission-rate')
  async updateCommissionRate(
    @CurrentUser() user: User,
    @Body() body: { platformCommissionRate: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (body?.platformCommissionRate === undefined || body?.platformCommissionRate === null || typeof body.platformCommissionRate !== 'number') {
      throw new BadRequestException('platformCommissionRate (number 0–50) is required');
    }
    return this.adminService.updateCommissionRate(body.platformCommissionRate);
  }

  /** Persist live-scores SSE alert thresholds (shared across admins). */
  @Audited('settings_stream_alerts', 'settings')
  @Patch('settings/stream-alert-thresholds')
  async updateStreamAlertThresholds(
    @CurrentUser() user: User,
    @Body()
    body: {
      warnActiveConnections: number;
      criticalActiveConnections: number;
      warnEventsPerMinute: number;
      warnAvgPayloadBytes: number;
      warnStaleSeconds: number;
      criticalStaleSeconds: number;
    },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const keys = [
      'warnActiveConnections',
      'criticalActiveConnections',
      'warnEventsPerMinute',
      'warnAvgPayloadBytes',
      'warnStaleSeconds',
      'criticalStaleSeconds',
    ] as const;
    for (const k of keys) {
      if (body?.[k] === undefined || body?.[k] === null || typeof body[k] !== 'number') {
        throw new BadRequestException(`Missing or invalid numeric field: ${k}`);
      }
    }
    return this.adminService.updateStreamAlertThresholds(body);
  }

  @Get('analytics/commission-revenue')
  async getCommissionRevenue(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getCommissionRevenue();
  }

  @Get('content-pages')
  async getContentPages(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getContentPages();
  }

  @Get('audit-log')
  async getAuditLog(
    @CurrentUser() user: User,
    @Query('limit') limit?: string,
    @Query('adminId') adminId?: string,
    @Query('action') action?: string,
    @Query('category') category?: string,
    @Query('targetType') targetType?: string,
    @Query('targetId') targetId?: string,
    @Query('beforeId') beforeId?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const limitNum = limit ? Math.min(200, parseInt(limit, 10) || 100) : 100;
    return this.adminService.getAuditLog(limitNum, {
      adminId: adminId ? parseInt(adminId, 10) || undefined : undefined,
      action: action || undefined,
      category: category || undefined,
      targetType: targetType || undefined,
      targetId: targetId?.trim() || undefined,
      beforeId: beforeId ? parseInt(beforeId, 10) || undefined : undefined,
    });
  }

  @Get('smtp-settings')
  async getSmtpSettings(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getSmtpSettings();
  }

  @Audited('settings_smtp', 'settings')
  @Patch('smtp-settings')
  async updateSmtpSettings(
    @CurrentUser() user: User,
    @Body() body: { host?: string; port?: number; username?: string; password?: string; encryption?: string; fromEmail?: string; fromName?: string; adminNotificationEmail?: string | null },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.updateSmtpSettings(body);
  }

  @Audited('marketing_welcome_run', 'marketing')
  @Post('marketing/run-welcome')
  async runWelcomeSeries(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.marketingCampaigns.runWelcomeSeries();
  }

  @Audited('marketing_daily_run', 'marketing')
  @Post('marketing/run-daily')
  async runDailyPromos(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.marketingCampaigns.runDailyPromos();
  }

  @Get('settings/paystack')
  async getPaystackSettings(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getPaystackSettings();
  }

  @Audited('settings_paystack', 'settings')
  @Patch('settings/paystack')
  async updatePaystackSettings(
    @CurrentUser() user: User,
    @Body() body: {
      secretKey?: string;
      publicKey?: string;
      mode?: string;
      transfersEnabled?: boolean;
      clearSecretKey?: boolean;
    },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.updatePaystackSettings(body);
  }

  @Post('test-email')
  async sendTestEmail(@CurrentUser() user: User, @Body() body: { to: string }) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.sendTestEmail(body.to);
  }

  @Get('telegram/status')
  async telegramStatus(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return { ...this.telegramChannel.status(), vip: this.telegramVip.status() };
  }

  @Get('telegram/vip/status')
  async telegramVipStatus(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.telegramVip.status();
  }

  @Post('telegram/vip/test')
  async telegramVipTest(@CurrentUser() user: User, @Body() body?: { text?: string }) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramVip.sendTestMessage(body?.text);
    if (!result.ok) throw new BadRequestException(result.error || 'VIP Telegram send failed');
    return { ok: true, ...this.telegramVip.status() };
  }

  @Post('telegram/vip/setup-webhook')
  async telegramVipSetupWebhook(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramVip.setupWebhook();
    if (!result.ok) throw new BadRequestException(result.error || 'Webhook setup failed');
    return result;
  }

  @Post('telegram/vip/kick-expired')
  async telegramVipKickExpired(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.telegramVip.kickExpired();
  }

  @Post('test-telegram')
  async sendTestTelegram(@CurrentUser() user: User, @Body() body?: { text?: string }) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramChannel.sendTestMessage(body?.text);
    if (!result.ok) {
      throw new BadRequestException(result.error || 'Telegram send failed');
    }
    return { ok: true, ...this.telegramChannel.status() };
  }

  @Post('telegram/growth-now')
  async telegramGrowthNow(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramChannel.postGrowthMessage(`admin-${Date.now()}`);
    if (!result.ok) {
      throw new BadRequestException(result.error || 'Telegram growth post failed');
    }
    return { ok: true, ...this.telegramChannel.status() };
  }

  @Post('telegram/advice-now')
  async telegramAdviceNow(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramChannel.postAdviceMessage(`admin-${Date.now()}`);
    if (!result.ok) {
      throw new BadRequestException(result.error || 'Telegram advice post failed');
    }
    return { ok: true, ...this.telegramChannel.status() };
  }

  @Post('telegram/community-appeal-now')
  async telegramCommunityAppealNow(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramChannel.postCommunityAppealMessage();
    if (!result.ok) {
      throw new BadRequestException(result.error || 'Telegram community appeal failed');
    }
    return { ok: true, ...this.telegramChannel.status() };
  }

  @Post('telegram/tipster-recruit-now')
  async telegramTipsterRecruitNow(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramChannel.postTipsterRecruitMessage();
    if (!result.ok) {
      throw new BadRequestException(result.error || 'Telegram tipster recruit failed');
    }
    return { ok: true, ...this.telegramChannel.status() };
  }

  @Post('telegram/partner-1xbet-now')
  async telegramPartner1xBetNow(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramChannel.postPartner1xBetMessage();
    if (!result.ok) {
      throw new BadRequestException(result.error || 'Telegram 1xBet partner post failed');
    }
    return { ok: true, ...this.telegramChannel.status() };
  }

  @Post('telegram/sync-seo')
  async telegramSyncSeo(@CurrentUser() user: User, @Body() body?: { description?: string }) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const result = await this.telegramChannel.syncChannelSeoDescription(body?.description);
    if (!result.ok) {
      throw new BadRequestException(result.error || 'Telegram SEO sync failed');
    }
    return { ok: true, ...this.telegramChannel.status() };
  }

  @Patch('content-pages/:slug')
  async updateContentPage(
    @CurrentUser() user: User,
    @Param('slug') slug: string,
    @Body() body: { title?: string; content?: string; metaDescription?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.updateContentPage(user.id, slug, body);
  }

  // News Management
  @Get('news')
  async getNewsArticles(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.newsService.adminList();
  }

  @Get('news/:id')
  async getNewsArticle(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const a = await this.newsService.findById(id);
    if (!a) throw new NotFoundException('Article not found');
    return a;
  }

  @Post('news')
  async createNewsArticle(
    @CurrentUser() user: User,
    @Body() body: { slug: string; title: string; excerpt?: string; content: string; category?: string; sport?: string; imageUrl?: string; sourceUrl?: string; featured?: boolean; metaDescription?: string; publishedAt?: string; language?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.newsService.create({
      slug: body.slug,
      title: body.title,
      excerpt: body.excerpt,
      content: body.content,
      category: (body.category as NewsCategory) || 'news',
      sport: normalizeNewsSport(body.sport),
      imageUrl: body.imageUrl,
      sourceUrl: body.sourceUrl,
      featured: body.featured,
      metaDescription: body.metaDescription,
      publishedAt: body.publishedAt ? new Date(body.publishedAt) : null,
      language: body.language || 'en',
    });
  }

  @Patch('news/:id')
  async updateNewsArticle(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { slug?: string; title?: string; excerpt?: string; content?: string; category?: string; sport?: string; imageUrl?: string; sourceUrl?: string; featured?: boolean; metaDescription?: string; publishedAt?: string; language?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const update: Partial<NewsArticle> = {};
    if (body.slug !== undefined) update.slug = body.slug;
    if (body.title !== undefined) update.title = body.title;
    if (body.excerpt !== undefined) update.excerpt = body.excerpt;
    if (body.content !== undefined) update.content = body.content;
    if (body.category !== undefined) update.category = body.category as NewsCategory;
    if (body.sport !== undefined) update.sport = normalizeNewsSport(body.sport);
    if (body.imageUrl !== undefined) update.imageUrl = body.imageUrl;
    if (body.sourceUrl !== undefined) update.sourceUrl = body.sourceUrl;
    if (body.featured !== undefined) update.featured = body.featured;
    if (body.metaDescription !== undefined) update.metaDescription = body.metaDescription;
    if (body.publishedAt !== undefined) update.publishedAt = body.publishedAt ? new Date(body.publishedAt) : null;
    if (body.language !== undefined) update.language = body.language;
    return this.newsService.update(id, update);
  }

  @Audited('news_deleted', 'news_article')
  @Delete('news/:id')
  async deleteNewsArticle(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    await this.newsService.delete(id);
    return { ok: true };
  }

  @Post('news/sync-transfers')
  async syncTransfers(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.transfersSyncService.sync();
  }

  // Resources Management
  @Get('resources/categories')
  async getResourceCategories(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.resourcesService.adminListCategories();
  }

  @Get('resources/categories/:id')
  async getResourceCategory(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const cat = await this.resourcesService.adminGetCategory(id);
    if (!cat) throw new NotFoundException('Category not found');
    return cat;
  }

  @Post('resources/categories')
  async createResourceCategory(
    @CurrentUser() user: User,
    @Body() body: { slug: string; name: string; description?: string; level?: string; sortOrder?: number; language?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.resourcesService.adminCreateCategory({ ...body, language: body.language || 'en' } as any);
  }

  @Patch('resources/categories/:id')
  async updateResourceCategory(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { slug?: string; name?: string; description?: string; level?: string; sortOrder?: number; language?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.resourcesService.adminUpdateCategory(id, body as any);
  }

  @Get('resources/items/:id')
  async getResourceItem(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const item = await this.resourcesService.adminGetItem(id);
    if (!item) throw new NotFoundException('Item not found');
    return item;
  }

  @Post('resources/items')
  async createResourceItem(
    @CurrentUser() user: User,
    @Body() body: { categoryId: number; slug: string; title: string; excerpt?: string; content: string; type?: string; sport?: string | null; durationMinutes?: number; toolConfig?: object; featured?: boolean; sortOrder?: number; publishedAt?: string; language?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.resourcesService.adminCreateItem({
      ...body,
      type: body.type as any,
      sport: body.sport?.trim() ? body.sport.trim().toLowerCase() : null,
      toolConfig: body.toolConfig as any,
      publishedAt: body.publishedAt ? new Date(body.publishedAt) : null,
      language: body.language || 'en',
    } as any);
  }

  @Patch('resources/items/:id')
  async updateResourceItem(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { slug?: string; title?: string; excerpt?: string; content?: string; type?: string; sport?: string | null; durationMinutes?: number; toolConfig?: object; featured?: boolean; sortOrder?: number; publishedAt?: string; language?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const update: any = { ...body, type: body.type as any, toolConfig: body.toolConfig as any, publishedAt: body.publishedAt !== undefined ? (body.publishedAt ? new Date(body.publishedAt) : null) : undefined };
    if (body.language !== undefined) update.language = body.language;
    if (body.sport !== undefined) update.sport = body.sport?.trim() ? body.sport.trim().toLowerCase() : null;
    return this.resourcesService.adminUpdateItem(id, update);
  }

  @Delete('resources/items/:id')
  async deleteResourceItem(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    await this.resourcesService.adminDeleteItem(id);
    return { ok: true };
  }

  // Ads Management
  @Get('ads/zones')
  async getAdZones(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adsService.adminGetZones();
  }

  @Get('ads/campaigns')
  async getAdCampaigns(@CurrentUser() user: User, @Query('zoneId') zoneId?: string) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adsService.adminGetCampaigns(zoneId ? parseInt(zoneId, 10) : undefined);
  }

  @Post('ads/campaigns')
  async createAdCampaign(
    @CurrentUser() user: User,
    @Body() body: { zoneId: number; advertiserName: string; imageUrl: string; targetUrl: string; startDate: string; endDate: string; status?: string; costPerClick?: number; costPerMille?: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adsService.adminCreateCampaign({
      ...body,
      status: body.status as any,
      startDate: new Date(body.startDate),
      endDate: new Date(body.endDate),
      costPerClick: body.costPerClick ?? 0,
      costPerMille: body.costPerMille ?? 0,
    });
  }

  @Audited('ad_campaign_update', 'ad_campaign')
  @Patch('ads/campaigns/:id')
  async updateAdCampaign(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { advertiserName?: string; imageUrl?: string; targetUrl?: string; startDate?: string; endDate?: string; status?: string; costPerClick?: number; costPerMille?: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const data: any = { ...body };
    if (body.startDate) data.startDate = new Date(body.startDate);
    if (body.endDate) data.endDate = new Date(body.endDate);
    return this.adsService.adminUpdateCampaign(id, data);
  }

  @Audited('ad_campaign_deleted', 'ad_campaign')
  @Delete('ads/campaigns/:id')
  async deleteAdCampaign(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    await this.adsService.adminDeleteCampaign(id);
    return { ok: true };
  }

  @Post('ads/upload')
  @UseInterceptors(FileInterceptor('image', {
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
      if (allowed.includes(file.mimetype)) cb(null, true);
      else cb(new Error('Invalid file type. Use JPEG, PNG, GIF or WebP.'), false);
    },
  }))
  async uploadAdImage(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adsService.uploadAdImage(file);
  }

  // Notifications Management
  @Get('notifications')
  async getAllNotifications(
    @CurrentUser() user: User,
    @Query('userId') userId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('audience') audience?: 'followers' | 'subscribers',
    @Query('deliveryMode') deliveryMode?: 'teaser' | 'detailed_card',
    @Query('type') type?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getAllNotifications({
      userId: userId ? parseInt(userId, 10) : undefined,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      audience,
      deliveryMode,
      type,
    });
  }

  @Get('notifications/delivery-audit')
  async getNotificationDeliveryAudit(
    @CurrentUser() user: User,
    @Query('limit') limit?: string,
    @Query('audience') audience?: 'followers' | 'subscribers',
    @Query('deliveryMode') deliveryMode?: 'teaser' | 'detailed_card',
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getNotificationDeliveryAudit({
      limit: limit ? parseInt(limit, 10) : undefined,
      audience,
      deliveryMode,
    });
  }

  @Delete('notifications/:id')
  async deleteNotification(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.deleteNotification(id);
  }

  // Purchases Management
  @Get('purchases')
  async getAllPurchases(
    @CurrentUser() user: User,
    @Query('userId') userId?: string,
    @Query('accumulatorId') accumulatorId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getAllPurchases({
      userId: userId ? parseInt(userId, 10) : undefined,
      accumulatorId: accumulatorId ? parseInt(accumulatorId, 10) : undefined,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  // Deposits Management
  @Get('deposits')
  async getAllDeposits(
    @CurrentUser() user: User,
    @Query('userId') userId?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getAllDeposits({
      userId: userId ? parseInt(userId, 10) : undefined,
      status,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Audited('deposit_status_change', 'deposit')
  @Patch('deposits/:id/status')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async updateDepositStatus(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.updateDepositStatus(id, body.status);
  }

  // Withdrawals Management
  @Get('withdrawals')
  async getAllWithdrawals(
    @CurrentUser() user: User,
    @Query('userId') userId?: string,
    @Query('status') status?: string,
    @Query('payoutType') payoutType?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getAllWithdrawals({
      userId: userId ? parseInt(userId, 10) : undefined,
      status,
      payoutType,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Patch('withdrawals/:id/status')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async updateWithdrawalStatus(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status: string; failureReason?: string; externalTxHash?: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.updateWithdrawalStatus(
      user.id,
      id,
      body.status,
      body.failureReason,
      body.externalTxHash,
    );
  }

  // Payout Methods Management
  @Get('payout-methods')
  async getAllPayoutMethods(
    @CurrentUser() user: User,
    @Query('userId') userId?: string,
    @Query('limit') limit?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.getAllPayoutMethods({
      userId: userId ? parseInt(userId, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  // Pick Management
  @Audited('pick_status_change', 'pick')
  @Patch('picks/:id/status')
  async updatePickStatus(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.updatePickStatus(id, body.status);
  }

  @Audited('picks_bulk_deleted', 'pick')
  @Post('picks/bulk-delete')
  async bulkDeletePicks(@CurrentUser() user: User, @Body() body: { ids?: number[] }) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const ids = Array.isArray(body?.ids) ? body.ids : [];
    return this.adminService.bulkDeletePicks(ids);
  }

  @Audited('pick_deleted', 'pick')
  @Delete('picks/:id')
  async deletePick(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.deletePick(id);
  }

  // Marketplace Management
  @Audited('marketplace_listing_update', 'accumulator')
  @Patch('marketplace/:accumulatorId')
  async updateMarketplaceListing(
    @CurrentUser() user: User,
    @Param('accumulatorId', ParseIntPipe) accumulatorId: number,
    @Body() body: { price?: number; status?: string; maxPurchases?: number },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.updateMarketplaceListing(accumulatorId, body);
  }

  @Audited('marketplace_listing_removed', 'accumulator')
  @Post('marketplace/:accumulatorId/remove')
  async removeMarketplaceListing(
    @CurrentUser() user: User,
    @Param('accumulatorId', ParseIntPipe) accumulatorId: number,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.removeMarketplaceListing(accumulatorId);
  }

  // Escrow Management
  @Audited('escrow_status_change', 'escrow')
  @Patch('escrow/:id/status')
  async updateEscrowStatus(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.updateEscrowStatus(id, body.status);
  }

  // Wallet Management
  @Audited('wallet_adjusted', 'user')
  @Post('wallets/:userId/adjust')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async adjustWalletBalance(
    @CurrentUser() user: User,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() body: { amount: number; reason: string },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.adjustWalletBalance(userId, body.amount, body.reason);
  }

  @Audited('wallet_freeze_change', 'user')
  @Patch('wallets/:userId/freeze')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async freezeWallet(
    @CurrentUser() user: User,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() body: { freeze: boolean },
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.adminService.freezeWallet(userId, body.freeze);
  }

  // Advanced Analytics Endpoints
  @Get('analytics/time-series')
  async getTimeSeries(
    @CurrentUser() user: User,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('interval') interval?: 'day' | 'week' | 'month',
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const start = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const end = endDate ? new Date(endDate) : new Date();
    return this.analyticsService.getTimeSeriesData(start, end, interval || 'day');
  }

  @Get('analytics/conversion-funnel')
  async getConversionFunnel(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.analyticsService.getConversionFunnel();
  }

  @Get('analytics/user-behavior')
  async getUserBehavior(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.analyticsService.getUserBehaviorAnalytics();
  }

  @Get('analytics/revenue')
  async getRevenueAnalytics(
    @CurrentUser() user: User,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;
    return this.analyticsService.getRevenueAnalytics(start, end);
  }

  @Get('analytics/cohorts')
  async getUserCohorts(
    @CurrentUser() user: User,
    @Query('days') days?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.analyticsService.getUserCohorts(days ? parseInt(days, 10) : 90);
  }

  @Get('analytics/retention')
  async getRetention(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.analyticsService.getRetentionMetrics();
  }

  @Get('analytics/visitors')
  async getVisitorStats(
    @CurrentUser() user: User,
    @Query('days') days?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.analyticsService.getVisitorStats(days ? parseInt(days, 10) : 7);
  }

  /** Members and guests active in a window (5m … 90d), newest first. */
  @Get('analytics/active-users')
  async getActiveUsers(
    @CurrentUser() user: User,
    @Query('window') window?: string,
    @Query('type') type?: string,
    @Query('search') search?: string,
    @Query('includeAdmins') includeAdmins?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const windows: Record<string, number> = {
      '5m': 5,
      '30m': 30,
      '1h': 60,
      '24h': 24 * 60,
      '7d': 7 * 24 * 60,
      '30d': 30 * 24 * 60,
      '90d': 90 * 24 * 60,
    };
    return this.analyticsService.getActiveUsers({
      windowMinutes: windows[window ?? ''] ?? 5,
      type: type === 'members' || type === 'guests' ? type : 'all',
      search,
      includeAdmins: includeAdmins === 'true',
      page: parseInt(page ?? '1', 10) || 1,
      limit: parseInt(limit ?? '50', 10) || 50,
    });
  }

  /** Acca Generator adoption: unique users + generations over a period. */
  @Get('analytics/acca-generator')
  async getAccaGeneratorUsage(
    @CurrentUser() user: User,
    @Query('days') days?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.analyticsService.getAccaGeneratorUsage(days ? parseInt(days, 10) : 30);
  }

  @Get('analytics/sport-breakdown')
  async getSportBreakdown(@CurrentUser() user: User) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.analyticsService.getSportBreakdown();
  }

  @Get('analytics/revenue-trend')
  async getRevenueTrend(
    @CurrentUser() user: User,
    @Query('days') days?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.analyticsService.getRevenueTrend(days ? parseInt(days, 10) : 30);
  }

  @Get('analytics/top-tipsters-by-sport')
  async getTopTipstersBySport(
    @CurrentUser() user: User,
    @Query('limit') limit?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.analyticsService.getTopTipstersBySport(limit ? parseInt(limit, 10) : 5);
  }

  @Get('analytics/wallet')
  async getWalletAnalytics(
    @CurrentUser() user: User,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    const start = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const end = endDate ? new Date(endDate) : new Date();
    return this.analyticsService.getWalletAnalytics(start, end);
  }
}
