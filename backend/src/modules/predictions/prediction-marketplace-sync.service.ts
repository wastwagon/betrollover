import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AccumulatorTicket } from '../accumulators/entities/accumulator-ticket.entity';
import { AccumulatorPick } from '../accumulators/entities/accumulator-pick.entity';
import { PickMarketplace } from '../accumulators/entities/pick-marketplace.entity';
import { Prediction } from './entities/prediction.entity';
import { PredictionFixture } from './entities/prediction-fixture.entity';
import { Tipster } from './entities/tipster.entity';
import { TipstersSetupService } from './tipsters-setup.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ApiSettings } from '../admin/entities/api-settings.entity';
import { TipsterService } from '../tipster/tipster.service';
import { buildPickSeoTitle, formatFootballOutcomeLabel } from '@betrollover/shared-types';
import { ResultTrackerService } from './result-tracker.service';
import { TipsterSubscriptionPackage } from '../subscriptions/entities/tipster-subscription-package.entity';
import { Subscription } from '../subscriptions/entities/subscription.entity';
import { SubscriptionCouponAccess } from '../subscriptions/entities/subscription-coupon-access.entity';
import { isVipRosterUsername, VIP_PACKAGE_OWNER_USERNAME } from '../../config/vip-roster.config';
import { isFreeVipEnabled, isHouseVipGated } from '../../common/free-vip';
import { listingIsSubscriptionGated } from '../../common/subscription-gated-listing.util';
import { FORMER_FREE_DESK_USERNAMES, VIP_TIPSTER } from '../../config/vip-tipster.config';
import { TelegramVipService } from '../telegram/telegram-vip.service';
import { TelegramChannelService } from '../telegram/telegram-channel.service';

@Injectable()
export class PredictionMarketplaceSyncService {
  private readonly logger = new Logger(PredictionMarketplaceSyncService.name);

  constructor(
    @InjectRepository(AccumulatorTicket)
    private ticketRepo: Repository<AccumulatorTicket>,
    @InjectRepository(AccumulatorPick)
    private pickRepo: Repository<AccumulatorPick>,
    @InjectRepository(PickMarketplace)
    private marketplaceRepo: Repository<PickMarketplace>,
    @InjectRepository(Prediction)
    private predictionRepo: Repository<Prediction>,
    @InjectRepository(PredictionFixture)
    private predictionFixtureRepo: Repository<PredictionFixture>,
    @InjectRepository(Tipster)
    private tipsterRepo: Repository<Tipster>,
    @InjectRepository(ApiSettings)
    private apiSettingsRepo: Repository<ApiSettings>,
    @InjectRepository(TipsterSubscriptionPackage)
    private packageRepo: Repository<TipsterSubscriptionPackage>,
    @InjectRepository(Subscription)
    private subscriptionRepo: Repository<Subscription>,
    @InjectRepository(SubscriptionCouponAccess)
    private couponAccessRepo: Repository<SubscriptionCouponAccess>,
    private tipstersSetup: TipstersSetupService,
    private telegramVip: TelegramVipService,
    private telegramChannel: TelegramChannelService,
    private notificationsService: NotificationsService,
    private tipsterService: TipsterService,
    @Inject(forwardRef(() => ResultTrackerService))
    private resultTrackerService: ResultTrackerService,
  ) {}

  /** Same minimum ROI / win rate as human paid picks; optional GHS price for qualifying AI tipsters. */
  private async loadAiMarketplacePricing(): Promise<{
    minimumROI: number;
    minimumWinRate: number;
    aiMarketplaceCouponPrice: number;
  }> {
    try {
      const row = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
      return {
        minimumROI: Number(row?.minimumROI ?? 20.0),
        minimumWinRate: Number(row?.minimumWinRate ?? 30.0),
        aiMarketplaceCouponPrice: Math.max(0, Math.round(Number(row?.aiMarketplaceCouponPrice ?? 5.0) * 100) / 100),
      };
    } catch {
      return { minimumROI: 20.0, minimumWinRate: 30.0, aiMarketplaceCouponPrice: 5.0 };
    }
  }

  /**
   * Sync a prediction to the marketplace.
   * Price is 0 unless platform minimum ROI + win rate are met and ai_marketplace_coupon_price > 0 (admin settings).
   * Creates accumulator_ticket, accumulator_picks, pick_marketplace.
   * Skips if tipster has no userId (not yet linked to user).
   */
  async syncToMarketplace(
    prediction: Prediction,
    fixtures: PredictionFixture[],
    tipster: Tipster,
  ): Promise<{ accumulatorId: number } | null> {
    if (!tipster.userId) {
      await this.tipstersSetup.ensureTipsterHasUser(tipster);
      if (!tipster.userId) {
        this.logger.warn(`Tipster ${tipster.username} could not get user, skipping marketplace sync`);
        return null;
      }
    }

    const onRoster = isVipRosterUsername(tipster.username) && isHouseVipGated();
    const freeVip = isFreeVipEnabled();
    const policy = await this.loadAiMarketplacePricing();
    // Same basis as human paid coupons (accumulators.create) and marketplace listings:
    // ROI / win rate from settled accumulator tickets — not tipsters.roi/winRate, which the
    // prediction tracker maintains with a different formula (pending picks dilute win rate).
    const ticketStats = await this.tipsterService.getStats(tipster.userId!, 'user');
    const roi = ticketStats.roi;
    const winRate = ticketStats.winRate;
    const meetsThresholds = roi >= policy.minimumROI && winRate >= policy.minimumWinRate;
    // Free VIP trust phase: every AI coupon is free.
    const listPrice = onRoster || freeVip
      ? 0
      : meetsThresholds && policy.aiMarketplaceCouponPrice > 0
        ? policy.aiMarketplaceCouponPrice
        : 0;
    const housePackageId = onRoster ? await this.houseVipPackageId() : null;

    const existing = await this.marketplaceRepo.findOne({
      where: { predictionId: prediction.id },
    });
    if (existing) {
      // Re-evaluate price (e.g. after deploy fixes stats source or admin threshold changes). Only adjust active pending listings.
      const ticket = await this.ticketRepo.findOne({
        where: { id: existing.accumulatorId },
        select: ['id', 'price', 'status', 'result'],
      });
      const pending = !!ticket && ticket.status === 'active' && ticket.result === 'pending';
      if (pending && onRoster) {
        await this.gateExistingRosterListing(prediction.id, ticket!, existing, housePackageId);
      } else if (pending && listingIsSubscriptionGated(existing) && isVipRosterUsername(tipster.username)) {
        await this.ticketRepo.update(ticket!.id, { price: 0 });
        await this.marketplaceRepo.update(
          { id: existing.id },
          { price: 0, placement: 'marketplace', subscriptionPackageId: null },
        );
        await this.couponAccessRepo.delete({ accumulatorId: ticket!.id });
        this.logger.log(`Free VIP: ungated roster listing for prediction ${prediction.id} (accumulator ${ticket!.id})`);
      } else if (pending && Number(ticket!.price) !== listPrice) {
        await this.ticketRepo.update(ticket!.id, { price: listPrice });
        await this.marketplaceRepo.update({ id: existing.id }, { price: listPrice });
        this.logger.log(
          `Updated AI listing price for prediction ${prediction.id} (accumulator ${ticket!.id}): ${ticket!.price} -> ${listPrice} GHS`,
        );
      } else {
        this.logger.log(`Prediction ${prediction.id} already on marketplace (accumulator ${existing.accumulatorId})`);
      }
      return { accumulatorId: existing.accumulatorId };
    }

    if (onRoster && !housePackageId) {
      this.logger.warn(
        `VIP roster tipster ${tipster.username} has no house package; not publishing prediction ${prediction.id}`,
      );
      return null;
    }

    // Check for duplicate: same tipster, same fixtures, same markets/odds
    const duplicate = await this.findDuplicateCoupon(tipster.userId, fixtures);
    if (duplicate) {
      this.logger.debug(`Duplicate pick for tipster ${tipster.username}, skipping prediction ${prediction.id}`);
      return { accumulatorId: duplicate };
    }

    // Unique (user_id, title): SEO title from first leg; append prediction id for uniqueness.
    const isMulti = fixtures.length > 1;
    const seoTitle = buildPickSeoTitle(
      fixtures.map((f) => ({
        homeTeam: f.homeTeam,
        awayTeam: f.awayTeam,
        matchDescription: `${f.homeTeam} vs ${f.awayTeam}`,
        prediction: formatFootballOutcomeLabel(f.selectedOutcome),
        outcomeKey: f.selectedOutcome,
        matchDate: f.matchDate,
      })),
    );
    const rawTitle = (prediction.predictionTitle || '').trim();
    const baseTitle =
      seoTitle ||
      (this.isMatchBasedTitle(rawTitle)
        ? isMulti
          ? '2-Pick Acca'
          : 'Single'
        : rawTitle || (isMulti ? '2-Pick Acca' : 'Single'));
    // Public display strips " · #id"; keep it for unique (user_id, title).
    const title = seoTitle
      ? `${seoTitle} · #${prediction.id}`
      : `${baseTitle} · #${prediction.id}`;
    const totalOdds = fixtures.reduce((acc, f) => acc * Number(f.selectionOdds), 1);

    const ticket = this.ticketRepo.create({
      userId: tipster.userId,
      title,
      description: onRoster
        ? 'Free on the Rollover board when signed in; VIP plans stay separate. Settled record is public.'
        : isVipRosterUsername(tipster.username)
          ? 'Free VIP — unlocked for everyone. Settled record is public.'
          : isMulti
          ? 'Hand-picked accumulator from our tipsters.'
          : 'Single-fixture tip from our AI tipsters.',
      sport: 'Football',
      totalPicks: fixtures.length,
      totalOdds: Math.round(totalOdds * 1000) / 1000,
      price: listPrice,
      status: 'active',
      result: 'pending',
      isMarketplace: true,
    });
    await this.ticketRepo.save(ticket);

    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i];
      const pick = this.pickRepo.create({
        accumulatorId: ticket.id,
        fixtureId: f.fixtureId,
        matchDescription: `${f.homeTeam} vs ${f.awayTeam}`,
        prediction: formatFootballOutcomeLabel(f.selectedOutcome),
        outcomeKey: f.selectedOutcome || null,
        odds: f.selectionOdds,
        matchDate: f.matchDate,
        result: 'pending',
      });
      await this.pickRepo.save(pick);
    }

    await this.marketplaceRepo.save({
      accumulatorId: ticket.id,
      sellerId: tipster.userId,
      price: listPrice,
      status: 'active',
      predictionId: prediction.id,
      maxPurchases: 999999,
      placement: onRoster ? 'both' : 'marketplace',
      subscriptionPackageId: onRoster ? housePackageId : null,
    });
    const rosterLegs = fixtures.map((f) => ({
      matchDescription: `${f.homeTeam} vs ${f.awayTeam}`,
      prediction: formatFootballOutcomeLabel(f.selectedOutcome),
      odds: Number(f.selectionOdds),
      matchDate: f.matchDate,
    }));
    if (onRoster && housePackageId) {
      await this.linkRosterCoupon(ticket.id, housePackageId);
      const tipsterName = tipster.displayName || tipster.username;
      this.telegramVip
        .postVipCoupon({
          couponId: ticket.id,
          title,
          totalOdds: Number(ticket.totalOdds),
          tipsterName,
          legs: rosterLegs,
        })
        .catch(() => {});
      this.telegramChannel
        .postVipSlipTeaser({
          couponId: ticket.id,
          totalOdds: Number(ticket.totalOdds),
          tipsterName,
        })
        .catch(() => {});
      await this.notifyRosterSubscribers({
        packageId: housePackageId,
        tipsterUserId: tipster.userId,
        tipsterDisplayName: tipsterName,
        couponTitle: title,
        accumulatorId: ticket.id,
        totalOdds: Number(ticket.totalOdds),
        legs: rosterLegs.map((leg) => ({
          ...leg,
          matchDate: leg.matchDate ? new Date(leg.matchDate).toISOString() : null,
        })),
      });
    }

    const freshTipster = await this.tipsterRepo.findOne({
      where: { id: tipster.id },
      select: ['id', 'userId', 'displayName'],
    });
    if (freshTipster?.userId && !onRoster) {
      await this.notificationsService
        .notifyFollowersOfNewCoupon({
          tipsterId: freshTipster.id,
          tipsterUserId: freshTipster.userId,
          tipsterDisplayName: freshTipster.displayName,
          couponTitle: title,
          price: listPrice,
          accumulatorId: ticket.id,
          // Match human marketplace: detailed leg email only for free picks; paid = teaser only (no leg details in email).
          couponCard:
            listPrice === 0
              ? {
                  totalOdds: Number(ticket.totalOdds),
                  isSubscription: false,
                  legs: fixtures.map((f) => ({
                    matchDescription: `${f.homeTeam} vs ${f.awayTeam}`,
                    prediction: formatFootballOutcomeLabel(f.selectedOutcome),
                    odds: Number(f.selectionOdds),
                    matchDate: f.matchDate ? new Date(f.matchDate).toISOString() : null,
                  })),
                }
              : undefined,
        })
        .catch((e) => this.logger.warn(`Follower notify after AI sync: ${(e as Error).message}`));
    }

    this.logger.log(`Synced prediction ${prediction.id} to marketplace as accumulator ${ticket.id}`);
    this.resultTrackerService.scheduleLeaderboardRefresh('ai-marketplace-sync');
    return { accumulatorId: ticket.id };
  }

  /**
   * Pending roster listings stay subscription-gated even when the ticket price is already 0.
   * Without a house package, lock the listing so it is not an open free unlock.
   */
  private async gateExistingRosterListing(
    predictionId: number,
    ticket: Pick<AccumulatorTicket, 'id' | 'price'>,
    listing: PickMarketplace,
    housePackageId: number | null,
  ): Promise<void> {
    if (!housePackageId) {
      await this.ticketRepo.update(ticket.id, { price: 0 });
      await this.marketplaceRepo.update(
        { id: listing.id },
        { price: 0, placement: 'subscription', subscriptionPackageId: null },
      );
      this.logger.warn(
        `VIP roster prediction ${predictionId} has no house package; locked listing ${ticket.id}`,
      );
      return;
    }
    const alreadyGated =
      (listing.placement || '').toLowerCase() === 'both' &&
      Number(listing.subscriptionPackageId) === housePackageId &&
      Number(listing.price) === 0 &&
      Number(ticket.price) === 0;
    if (!alreadyGated) {
      await this.ticketRepo.update(ticket.id, { price: 0 });
      await this.marketplaceRepo.update(
        { id: listing.id },
        { price: 0, placement: 'both', subscriptionPackageId: housePackageId },
      );
      this.logger.log(`Gated VIP roster listing for prediction ${predictionId} (accumulator ${ticket.id})`);
    }
    await this.linkRosterCoupon(ticket.id, housePackageId);
  }

  private async notifyRosterSubscribers(params: {
    packageId: number;
    tipsterUserId: number;
    tipsterDisplayName: string;
    couponTitle: string;
    accumulatorId: number;
    totalOdds: number;
    legs: Array<{
      matchDescription: string;
      prediction: string;
      odds: number;
      matchDate?: string | null;
    }>;
  }): Promise<void> {
    const now = new Date();
    const rows = await this.subscriptionRepo.find({
      where: { packageId: params.packageId, status: 'active' },
      select: ['userId', 'endsAt'],
    });
    const recipientUserIds = rows
      .filter((row) => !row.endsAt || new Date(row.endsAt) > now)
      .map((row) => row.userId);
    await this.notificationsService
      .notifyUsersOfSubscriptionCoupon({
        recipientUserIds,
        tipsterUserId: params.tipsterUserId,
        tipsterDisplayName: params.tipsterDisplayName,
        couponTitle: params.couponTitle,
        accumulatorId: params.accumulatorId,
        couponCard: { totalOdds: params.totalOdds, legs: params.legs },
      })
      .catch((e) => this.logger.warn(`VIP subscriber notify: ${(e as Error).message}`));
  }

  private async houseVipPackageId(): Promise<number | null> {
    for (const username of [VIP_PACKAGE_OWNER_USERNAME, VIP_TIPSTER.username, ...FORMER_FREE_DESK_USERNAMES]) {
      const owner = await this.tipsterRepo.findOne({ where: { username }, select: ['userId'] });
      if (!owner?.userId) continue;
      const pkg = await this.packageRepo.findOne({
        where: { tipsterUserId: owner.userId, status: 'active' },
        order: { createdAt: 'ASC' },
      });
      if (pkg) return pkg.id;
    }
    return null;
  }

  private async linkRosterCoupon(accumulatorId: number, packageId: number): Promise<void> {
    await this.couponAccessRepo
      .createQueryBuilder()
      .insert()
      .values({ subscriptionPackageId: packageId, accumulatorId })
      .orIgnore()
      .execute();
  }

  /**
   * Backfill: sync all pending predictions to marketplace.
   * Use when predictions were created before sync was enabled, or after running setup/ai-tipsters.
   */
  async syncAllPendingToMarketplace(): Promise<{ synced: number; skipped: number; errors: string[] }> {
    const predictions = await this.predictionRepo.find({
      where: { status: 'pending' },
      relations: ['tipster'],
      order: { id: 'ASC' },
    });
    let synced = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (const prediction of predictions) {
      const tipster = prediction.tipster as Tipster | null;
      if (!tipster) {
        skipped++;
        errors.push(`Prediction ${prediction.id}: no tipster`);
        continue;
      }
      if (!tipster.userId) {
        await this.tipstersSetup.ensureTipsterHasUser(tipster);
        if (!tipster.userId) {
          skipped++;
          errors.push(`Prediction ${prediction.id}: tipster ${tipster.username} could not get user`);
          continue;
        }
      }

      const fixtures = await this.predictionFixtureRepo.find({
        where: { predictionId: prediction.id },
        order: { legNumber: 'ASC' },
      });
      if (fixtures.length === 0) {
        skipped++;
        errors.push(`Prediction ${prediction.id}: no fixtures`);
        continue;
      }

      try {
        const result = await this.syncToMarketplace(prediction, fixtures, tipster);
        if (result) synced++;
        else skipped++;
      } catch (e) {
        skipped++;
        errors.push(`Prediction ${prediction.id}: ${(e as Error).message}`);
      }
    }

    this.logger.log(`Sync to marketplace complete: ${synced} synced, ${skipped} skipped${errors.length ? `. Errors: ${errors.slice(0, 5).join('; ')}` : ''}`);
    return { synced, skipped, errors };
  }

  /**
   * Fix existing marketplace: update match-based titles and remove duplicates.
   * Call after deploying title/duplicate fixes.
   */
  async fixMarketplaceTitlesAndDedupe(): Promise<{ titlesUpdated: number; duplicatesDeactivated: number }> {
    const tickets = await this.ticketRepo.find({
      where: { isMarketplace: true },
      relations: ['picks'],
    });

    let titlesUpdated = 0;
    const seen = new Map<string, number>(); // fingerprint -> first accumulatorId
    const duplicatesToDeactivate: number[] = [];

    for (const ticket of tickets) {
      if (ticket.status !== 'active' || ticket.result !== 'pending') continue;

      const fingerprint = ticket.picks
        ?.map((p) => `${p.fixtureId}:${p.prediction}:${Number(p.odds)}`)
        .sort()
        .join('|');
      if (!fingerprint) continue;

      const key = `${ticket.userId}|${fingerprint}`;
      if (seen.has(key)) {
        duplicatesToDeactivate.push(ticket.id);
        continue;
      }
      seen.set(key, ticket.id);

      const seoTitle = buildPickSeoTitle(
        (ticket.picks || []).map((p) => ({
          matchDescription: p.matchDescription,
          prediction: p.prediction,
          outcomeKey: p.outcomeKey,
          matchDate: p.matchDate,
        })),
      );
      if (!seoTitle) continue;
      const newTitle = `${seoTitle} · #${ticket.id}`;
      if (ticket.title !== newTitle) {
        await this.ticketRepo.update(ticket.id, { title: newTitle });
        titlesUpdated++;
      }
    }

    for (const accId of duplicatesToDeactivate) {
      await this.ticketRepo.update(accId, { status: 'cancelled' });
      await this.marketplaceRepo.update({ accumulatorId: accId }, { status: 'removed' });
    }

    this.logger.log(`Fix complete: ${titlesUpdated} titles updated, ${duplicatesToDeactivate.length} duplicates deactivated`);
    return { titlesUpdated, duplicatesDeactivated: duplicatesToDeactivate.length };
  }

  /** Detect old title format: "Team A vs Team B & Team C vs Team D" */
  private isMatchBasedTitle(title: string | null): boolean {
    if (!title || title.length < 10) return false;
    return title.includes(' vs ') && title.includes(' & ');
  }

  /** Find existing accumulator with same tipster, fixtures, and markets. Returns accumulatorId or null. */
  private async findDuplicateCoupon(
    tipsterUserId: number,
    fixtures: PredictionFixture[],
  ): Promise<number | null> {
    const fixtureIds = fixtures
      .map((f) => f.fixtureId)
      .filter((id): id is number => id != null)
      .sort((a, b) => a - b);

    const existingTickets = await this.ticketRepo.find({
      where: { userId: tipsterUserId, isMarketplace: true, status: 'active', result: 'pending' },
      relations: ['picks'],
      order: { createdAt: 'DESC' },
    });

    for (const ticket of existingTickets) {
      if (!ticket.picks || ticket.picks.length !== fixtures.length) continue;
      const pickFixtureIds = ticket.picks
        .map((p) => p.fixtureId)
        .filter((id): id is number => id != null)
        .sort((a, b) => a - b);
      if (JSON.stringify(pickFixtureIds) !== JSON.stringify(fixtureIds)) continue;

      const existingFingerprint = ticket.picks
        .map((p) => `${p.fixtureId}:${p.prediction}:${Number(p.odds)}`)
        .sort()
        .join('|');

      const ourFormatted = fixtures
        .filter((f) => f.fixtureId != null)
        .map((f) => `${f.fixtureId}:${formatFootballOutcomeLabel(f.selectedOutcome)}:${Number(f.selectionOdds)}`)
        .sort()
        .join('|');

      if (existingFingerprint === ourFormatted) {
        return ticket.id;
      }
    }
    return null;
  }
}
