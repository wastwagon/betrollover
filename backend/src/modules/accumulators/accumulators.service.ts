import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  Logger,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, DataSource, EntityManager, IsNull } from 'typeorm';
import { AccumulatorTicket } from './entities/accumulator-ticket.entity';
import { AccumulatorBookingCodeCopy } from './entities/accumulator-booking-code-copy.entity';
import { AccumulatorPick } from './entities/accumulator-pick.entity';
import { PickMarketplace } from './entities/pick-marketplace.entity';
import { PickReaction } from './entities/pick-reaction.entity';
import { PickComment } from './entities/pick-comment.entity';
import { filterPickCommentContent } from './pick-comment-filter.util';
import { extractMentionUsernames } from './pick-comment-mentions.util';
import { sanitizeText } from '../../common/sanitize.util';
import { EscrowFund } from './entities/escrow-fund.entity';
import { UserPurchasedPick } from './entities/user-purchased-pick.entity';
import { User, UserRole } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { WalletService } from '../wallet/wallet.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EmailService } from '../email/email.service';
import { TelegramChannelService } from '../telegram/telegram-channel.service';
import { TelegramEligibilityService } from '../telegram/telegram-eligibility.service';
import { TelegramVipService } from '../telegram/telegram-vip.service';
import { Fixture } from '../fixtures/entities/fixture.entity';
import { SportEvent } from '../sport-events/entities/sport-event.entity';
import { FootballService } from '../football/football.service';
import { TipsterService } from '../tipster/tipster.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { ApiSettings } from '../admin/entities/api-settings.entity';
import { Tipster } from '../predictions/entities/tipster.entity';
import { TipstersApiService } from '../predictions/tipsters-api.service';
import { ResultTrackerService } from '../predictions/result-tracker.service';
import { ReferralsService } from '../referrals/referrals.service';
import { WalletTransaction } from '../wallet/entities/wallet-transaction.entity';
import { clampPlatformCommissionPercent } from '../../common/platform-commission';
import { couponUserFacingRef } from '../../common/coupon-public-label';
import { isAllowedAfricanBookmakerKey, LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING } from '@betrollover/shared-types';
import { isSubscriptionsEnabled } from '../../common/subscriptions-enabled';
import { isFreeVipEnabled, isFreeVipTipster, isHouseVipGated } from '../../common/free-vip';
import { ACCA_GENERATOR_LEGS_MAX } from '../acca-generator/acca-generator.constants';
import {
  ACCA_DESK_TIPSTER_TYPE,
  accaDeskPausedMarketplaceTicketExcludeRawSql,
  accaDeskPausedPublicExcludeRawSql,
  accaDeskPausedPublicExcludeSql,
  accaDeskPausedUsernames,
  isAccaDeskPublishingPaused,
} from '../../config/acca-desk-tipsters.config';
import { PUBLIC_CHANNEL_SURE_USERNAME, ROLLOVER_PLAN_DAYS } from '../../config/rollover-desk.config';
import {
  classicAiMarketplaceTicketExcludeRawSql,
  classicAiPublicExcludeRawSql,
  isClassicAiHiddenFromBrowse,
  isClassicAiHiddenFromPublic,
} from '../../common/classic-ai-public-visibility.util';
import {
  listingIsSubscriptionGated,
  marketplaceOpenFreeListingSql,
} from '../../common/subscription-gated-listing.util';
import { VIP_TIPSTER, VIP_TIPSTER_TYPE } from '../../config/vip-tipster.config';
import {
  isVipRosterUsername,
  VIP_PACKAGE_OWNER_USERNAME,
  vipRosterUsernameSqlList,
} from '../../config/vip-roster.config';
import { RolloverDay } from '../acca-generator/entities/rollover-day.entity';

/** Keep pick create aligned with Acca Generator max legs (admin can still lower Acca range). */
const MAX_SELECTIONS_PER_PICK = ACCA_GENERATOR_LEGS_MAX;

/** Sports that use sport_events table (eventId) rather than fixtures (fixtureId) */
const SPORT_EVENT_SPORTS = new Set(['basketball', 'rugby', 'mma', 'volleyball', 'hockey', 'american_football', 'tennis']);

const SPORT_DISPLAY_NAMES: Record<string, string> = {
  basketball: 'Basketball',
  rugby: 'Rugby',
  mma: 'MMA',
  volleyball: 'Volleyball',
  hockey: 'Hockey',
  american_football: 'American Football',
  tennis: 'Tennis',
  football: 'Football',
  multi: 'Multi-Sport',
  'multi-sport': 'Multi-Sport',
};

function ticketSportFilterValue(sport: string): string {
  return SPORT_DISPLAY_NAMES[sport.toLowerCase()] ?? sport;
}

export interface CreateAccumulatorDto {
  title: string;
  description?: string;
  price: number;
  isMarketplace: boolean;
  /**
   * Overall coupon sport: 'football' | 'basketball' | 'rugby' | … | 'multi' (mixed).
   * Used only for display; each selection carries its own `sport` for routing.
   */
  sport?: string;
  /** Placement: 'marketplace' | 'subscription' (default: marketplace). House VIP may use 'both'. */
  placement?: string;
  /** If placement includes subscription: package IDs to add coupon to */
  subscriptionPackageIds?: number[];
  /** Allowlisted bookmaker key; must be set together with bookingCode when either is provided */
  bookmakerKey?: string;
  bookingCode?: string;
  selections: {
    fixtureId?: number;
    /** For non-football sports: sport event ID from sport_events */
    eventId?: number;
    /** Per-selection sport — used to route to the correct table (fixture vs sport_event) */
    sport?: string;
    matchDescription: string;
    prediction: string;
    /** Canonical settlement key when known (e.g. Acca Generator / AI sync). */
    outcomeKey?: string | null;
    odds: number;
    matchDate?: string;
  }[];
}

type PickCommentTreeNode = {
  id: number;
  body: string;
  createdAt: Date;
  parentId: number | null;
  isOwn: boolean;
  user: { id: number; displayName: string; avatarUrl: string | null };
  replies: PickCommentTreeNode[];
};

@Injectable()
export class AccumulatorsService {
  private readonly logger = new Logger(AccumulatorsService.name);
  private houseVipListEnsure: Promise<number> | null = null;

  constructor(
    @InjectRepository(AccumulatorTicket)
    private ticketRepo: Repository<AccumulatorTicket>,
    @InjectRepository(AccumulatorBookingCodeCopy)
    private bookingCodeCopyRepo: Repository<AccumulatorBookingCodeCopy>,
    @InjectRepository(AccumulatorPick)
    private pickRepo: Repository<AccumulatorPick>,
    @InjectRepository(PickMarketplace)
    private marketplaceRepo: Repository<PickMarketplace>,
    @InjectRepository(PickReaction)
    private reactionRepo: Repository<PickReaction>,
    @InjectRepository(PickComment)
    private commentRepo: Repository<PickComment>,
    @InjectRepository(EscrowFund)
    private escrowRepo: Repository<EscrowFund>,
    @InjectRepository(UserPurchasedPick)
    private purchasedRepo: Repository<UserPurchasedPick>,
    @InjectRepository(User)
    private usersRepo: Repository<User>,
    @InjectRepository(Fixture)
    private fixtureRepo: Repository<Fixture>,
    @InjectRepository(SportEvent)
    private sportEventRepo: Repository<SportEvent>,
    @InjectRepository(ApiSettings)
    private apiSettingsRepo: Repository<ApiSettings>,
    @InjectRepository(Tipster)
    private tipsterRepo: Repository<Tipster>,
    @InjectRepository(WalletTransaction)
    private walletTxRepo: Repository<WalletTransaction>,
    @InjectRepository(RolloverDay)
    private rolloverDayRepo: Repository<RolloverDay>,
    @Inject(forwardRef(() => WalletService))
    private walletService: WalletService,
    @Inject(forwardRef(() => NotificationsService))
    private notificationsService: NotificationsService,
    @Inject(forwardRef(() => EmailService))
    private emailService: EmailService,
    private telegramChannelService: TelegramChannelService,
    private telegramEligibility: TelegramEligibilityService,
    private telegramVip: TelegramVipService,
    private footballService: FootballService,
    private tipsterService: TipsterService,
    @Inject(forwardRef(() => UsersService))
    private usersService: UsersService,
    private subscriptionsService: SubscriptionsService,
    private referralsService: ReferralsService,
    private dataSource: DataSource,
    @Inject(forwardRef(() => TipstersApiService))
    private tipstersApiService: TipstersApiService,
    @Inject(forwardRef(() => ResultTrackerService))
    private resultTrackerService: ResultTrackerService,
  ) { }

  async create(userId: number, dto: CreateAccumulatorDto) {
    // Public tipster list/leaderboard require a tipsters row — create/reactivate if missing.
    await this.usersService.ensureTipsterProfileForUserId(userId).catch((err) => {
      this.logger.warn(`ensureTipsterProfileForUserId(${userId}) failed: ${err?.message || err}`);
    });

    // Validate inputs
    if (!dto.title || dto.title.trim().length === 0) {
      throw new BadRequestException('Title is required');
    }

    // Check for duplicate title for this user to prevent unique constraint violation
    const existingTitle = await this.ticketRepo.findOne({
      where: { userId, title: dto.title.trim() }
    });
    if (existingTitle) {
      throw new BadRequestException(`You already have a pick with the title "${dto.title}". Please use a different title.`);
    }

    const policy = await this.loadSellingPolicy();
    if (policy.maxCouponsPerDay > 0 && !(await this.isExemptFromDailyCouponLimit(userId))) {
      const todayCount = await this.countCouponsCreatedUtcToday(userId);
      if (todayCount >= policy.maxCouponsPerDay) {
        throw new BadRequestException(
          `Daily pick limit reached (${policy.maxCouponsPerDay} per UTC day). You can create more after midnight UTC.`,
        );
      }
    }

    if (dto.title.length > 255) {
      throw new BadRequestException('Title must be 255 characters or less');
    }
    if (dto.selections.length === 0) {
      throw new BadRequestException('At least one selection is required');
    }
    if (dto.selections.length > MAX_SELECTIONS_PER_PICK) {
      throw new BadRequestException(
        `Maximum ${MAX_SELECTIONS_PER_PICK} selections allowed per pick`,
      );
    }

    // Validate price
    if (dto.price < 0) {
      throw new BadRequestException('Price cannot be negative');
    }
    if (dto.price > 10000) {
      throw new BadRequestException('Price cannot exceed GHS 10,000');
    }

    // Validate selections
    for (const selection of dto.selections) {
      if (!selection.matchDescription || selection.matchDescription.trim().length === 0) {
        throw new BadRequestException('Match description is required for all selections');
      }
      if (!selection.prediction || selection.prediction.trim().length === 0) {
        throw new BadRequestException('Prediction is required for all selections');
      }
      if (!selection.odds || selection.odds < 1.0) {
        throw new BadRequestException('Odds must be at least 1.0');
      }
      if (selection.odds > 1000) {
        throw new BadRequestException('Odds cannot exceed 1000');
      }
      // Use per-selection sport for routing validation, fall back to pick sport
      const selSport = (selection.sport || dto.sport || 'football').toLowerCase();
      if (dto.isMarketplace) {
        if (SPORT_EVENT_SPORTS.has(selSport)) {
          if (!selection.eventId || selection.eventId < 1) {
            throw new BadRequestException(`Event ID is required for ${selSport} selections when listing on marketplace (needed for settlement)`);
          }
        } else if (!selection.fixtureId || selection.fixtureId < 1) {
          throw new BadRequestException('Fixture ID is required for football selections when listing on marketplace (needed for settlement)');
        }
      }
    }

    let bookmakerKey: string | null = null;
    let bookingCode: string | null = null;
    const dtoBookie = (dto.bookmakerKey || '').trim().toLowerCase();
    const dtoCode = (dto.bookingCode || '').trim();
    if (dtoBookie || dtoCode) {
      if (!dtoBookie || !dtoCode) {
        throw new BadRequestException(
          'Bookmaker and booking code must both be filled in together, or leave both empty.',
        );
      }
      if (!isAllowedAfricanBookmakerKey(dtoBookie)) {
        throw new BadRequestException('Unsupported bookmaker.');
      }
      if (dtoCode.length > 128) {
        throw new BadRequestException('Booking code must be 128 characters or less.');
      }
      if (!/^[\sA-Za-z0-9\-_]+$/.test(dtoCode)) {
        throw new BadRequestException(
          'Booking code may only contain letters, numbers, spaces, hyphens, and underscores.',
        );
      }
      bookmakerKey = dtoBookie;
      bookingCode = dtoCode;
    }

    const rawPlacement = (dto.placement || 'marketplace').toLowerCase().trim();
    const isHouseVip = await this.telegramVip.isHouseVipUserId(userId);
    if (rawPlacement === 'both' && !isHouseVip) {
      throw new BadRequestException('Choose either marketplace or subscription — not both.');
    }
    const placementNorm: 'marketplace' | 'subscription' | 'both' =
      rawPlacement === 'both' && isHouseVip
        ? 'both'
        : rawPlacement === 'subscription'
          ? 'subscription'
          : 'marketplace';

    // VIP-only slips are included in the plan fee — never sold as paid marketplace picks.
    let price = dto.price && dto.price > 0 ? dto.price : 0;
    if (placementNorm === 'subscription' || placementNorm === 'both') {
      price = 0;
    }

    if (placementNorm === 'both') {
      if (!isSubscriptionsEnabled()) {
        throw new BadRequestException('VIP subscriptions are temporarily disabled. Publish to the marketplace instead.');
      }
      if (!dto.isMarketplace) {
        throw new BadRequestException('Marketplace placement requires listing on the marketplace.');
      }
      if (!(dto.subscriptionPackageIds?.length)) {
        throw new BadRequestException('Select your VIP package for subscription-only picks.');
      }
    } else if (placementNorm === 'subscription') {
      if (!isSubscriptionsEnabled()) {
        throw new BadRequestException('VIP subscriptions are temporarily disabled. Publish to the marketplace instead.');
      }
      if (dto.isMarketplace) {
        throw new BadRequestException('Subscription-only picks cannot be listed on the marketplace.');
      }
      if (!(dto.subscriptionPackageIds?.length)) {
        throw new BadRequestException('Select your VIP package for subscription-only picks.');
      }
    } else {
      if (!dto.isMarketplace) {
        throw new BadRequestException('Marketplace placement requires listing on the marketplace.');
      }
      if ((dto.subscriptionPackageIds?.length ?? 0) > 0) {
        throw new BadRequestException('Marketplace picks cannot be linked to a subscription package.');
      }
    }

    // ROI + win rate: paid marketplace listings only. VIP-only slips are always price 0.
    if (price > 0) {
      const user = await this.usersRepo.findOne({ where: { id: userId } });
      if (!user) throw new NotFoundException('User not found');

      const stats = await this.tipsterService.getStats(userId, user.role);
      const roiOk = stats.roi >= policy.minimumROI;
      const wrOk = stats.winRate >= policy.minimumWinRate;
      if (!roiOk || !wrOk) {
        const parts: string[] = [];
        if (!roiOk) {
          parts.push(`ROI ${stats.roi.toFixed(2)}% (minimum ${policy.minimumROI}%)`);
        }
        if (!wrOk) {
          parts.push(`win rate ${stats.winRate}% (minimum ${policy.minimumWinRate}%)`);
        }
        throw new BadRequestException(
          `Paid marketplace picks require both minimum ROI and win rate. Current: ${parts.join('; ')}. Use price 0 (free) until your settled results meet every requirement.`,
        );
      }
    }

    // Determine overall sport display: 'Multi-Sport' if picks span more than one sport
    const selectionSports = new Set(
      dto.selections.map((s) => (s.sport || dto.sport || 'football').toLowerCase()),
    );
    const isMixedSport = selectionSports.size > 1 || (dto.sport === 'multi');
    const couponSport = isMixedSport
      ? 'multi'
      : selectionSports.values().next().value ?? (dto.sport || 'football').toLowerCase();
    const sportDisplay = isMixedSport
      ? 'Multi-Sport'
      : (SPORT_DISPLAY_NAMES[couponSport] ?? 'Football');

    const totalOdds = dto.selections.reduce((a, s) => {
      const o = Number(s.odds);
      return a * (Number.isFinite(o) && o > 0 ? o : 1);
    }, 1);
    // Auto-approve ALL picks (both free and paid) — they become immediately available on marketplace
    const ticket = this.ticketRepo.create({
      userId,
      title: dto.title,
      description: dto.description || 'N/A',
      sport: sportDisplay,
      totalPicks: dto.selections.length,
      totalOdds: totalOdds < 1e9 ? Math.round(totalOdds * 1000) / 1000 : totalOdds,
      price: price,
      status: 'active',
      result: 'pending',
      isMarketplace: dto.isMarketplace || placementNorm === 'both',
      bookmakerKey,
      bookingCode,
    });
    await this.ticketRepo.save(ticket);

    // Store picks: each selection routes to fixtures or sport_events based on its own sport
    for (const s of dto.selections) {
      let fixtureId: number | null = null;
      let eventId: number | null = null;
      // Use per-selection sport, fall back to coupon-level sport
      const pickSport = (s.sport || couponSport || 'football').toLowerCase();

      if (SPORT_EVENT_SPORTS.has(pickSport) && s.eventId && typeof s.eventId === 'number') {
        const event = await this.sportEventRepo.findOne({
          where: { id: s.eventId, sport: pickSport },
          select: ['id'],
        });
        if (event) eventId = event.id;
      }

      // Football: fixture ID provided - lookup by apiId first (external), then by id (internal)
      if (pickSport === 'football' && s.fixtureId && typeof s.fixtureId === 'number') {
        let existingFixture = await this.fixtureRepo.findOne({
          where: { apiId: s.fixtureId },
        });
        if (!existingFixture) {
          existingFixture = await this.fixtureRepo.findOne({
            where: { id: s.fixtureId },
          });
        }

        if (!existingFixture) {
          // Fetch fixture from API and store it
          try {
            const apiFixtures = await this.footballService.getFixtures(
              s.matchDate ? new Date(s.matchDate).toISOString().split('T')[0] : undefined
            );
            const apiFixture = apiFixtures.find((f: any) => f.fixture.id === s.fixtureId);

            if (apiFixture) {
              const newFixture = this.fixtureRepo.create({
                apiId: apiFixture.fixture.id,
                homeTeamName: apiFixture.teams.home.name,
                awayTeamName: apiFixture.teams.away.name,
                leagueName: apiFixture.league.name,
                matchDate: new Date(apiFixture.fixture.date),
                status: apiFixture.fixture.status.short,
                homeScore: apiFixture.goals?.home ?? null,
                awayScore: apiFixture.goals?.away ?? null,
                syncedAt: new Date(),
              });
              const savedFixture = await this.fixtureRepo.save(newFixture);
              fixtureId = savedFixture.id;
            }
          } catch (error) {
            // If API fetch fails, continue without fixtureId (pick will still work)
            this.logger.warn(
              `Failed to fetch fixture ${s.fixtureId} from API, continuing without fixture reference`,
              error instanceof Error ? error.stack : String(error),
            );
          }
        } else {
          fixtureId = existingFixture.id;
        }
      }

      const outcomeKey =
        typeof s.outcomeKey === 'string' && s.outcomeKey.trim()
          ? s.outcomeKey.trim().toLowerCase().slice(0, 40)
          : null;
      const pick = this.pickRepo.create({
        accumulatorId: ticket.id,
        fixtureId: fixtureId || null,
        eventId,
        sport: pickSport,
        matchDescription: s.matchDescription,
        prediction: s.prediction,
        outcomeKey,
        odds: s.odds,
        matchDate: s.matchDate ? new Date(s.matchDate) : null,
      });
      await this.pickRepo.save(pick);
    }

    if (dto.isMarketplace || placementNorm === 'both') {
      await this.marketplaceRepo.save({
        accumulatorId: ticket.id,
        sellerId: userId,
        price,
        status: 'active',
        maxPurchases: 999999,
        placement: placementNorm === 'both' ? 'both' : 'marketplace',
        subscriptionPackageId: placementNorm === 'both' ? (dto.subscriptionPackageIds?.[0] ?? null) : null,
      });
      await this.notificationsService.create({
        userId,
        type: 'pick_published',
        title: 'Pick Published',
        message:
          placementNorm === 'both'
            ? 'Your VIP pick is live on the marketplace (legs covered for non-subscribers).'
            : price > 0
              ? `Your pick is now live on the marketplace at GHS ${price.toFixed(2)}.`
              : `Your free pick is now live on the marketplace.`,
        link: '/marketplace',
        icon: 'check',
        sendEmail: true,
        metadata: { pickId: String(ticket.id), pickTitle: dto.title || '' },
      }).catch(() => { });

      const creator = await this.usersRepo.findOne({ where: { id: userId }, select: ['displayName', 'username'] });
      const creatorName = creator?.displayName || creator?.username || 'Tipster';
      this.emailService.sendAdminNotification({
        type: 'new_coupon_posted',
        metadata: {
          couponId: ticket.id,
          creatorName,
          price,
          isFree: price === 0 && placementNorm !== 'both',
        },
      }).catch(() => { });

      const tipster = await this.tipsterRepo.findOne({
        where: { userId },
        select: ['id', 'displayName', 'tipsterType', 'username'],
      });
      const isAccaDesk = tipster?.tipsterType === ACCA_DESK_TIPSTER_TYPE;
      const onVipRoster = isVipRosterUsername(tipster?.username);
      const vipGated = onVipRoster && isHouseVipGated();
      const isFreePublicFace =
        (tipster?.username || '').toLowerCase() === PUBLIC_CHANNEL_SURE_USERNAME.toLowerCase();
      // Acca Desk stays off the public channel except the free faces (SureTwoFold, Free VIP roster).
      // Paid VIP roster posts to the private VIP channel, not the free channel.
      const mayTelegram = !vipGated && (!isAccaDesk || isFreePublicFace || onVipRoster);
      if (mayTelegram) {
        const elig = await this.telegramEligibility.canPostForUserId(userId);
        if (elig.ok) {
          this.telegramChannelService
            .postNewPick({
              couponId: ticket.id,
              title: dto.title,
              tipsterName: tipster?.displayName || creatorName,
              totalOdds: Number(ticket.totalOdds),
              isFree: price === 0,
              priceGhs: price > 0 ? price : undefined,
              bookmakerKey: price === 0 ? bookmakerKey : undefined,
              bookingCode: price === 0 ? bookingCode : undefined,
              legs: dto.selections.map((s) => ({
                matchDescription: s.matchDescription,
                prediction: s.prediction,
                odds: Number(s.odds),
                matchDate: s.matchDate || null,
              })),
              isFreeVip: onVipRoster && price === 0,
            })
            .catch(() => {});
        }
      }
      if (tipster && !vipGated) {
        await this.notificationsService.notifyFollowersOfNewCoupon({
          tipsterId: tipster.id,
          tipsterUserId: userId,
          tipsterDisplayName: tipster.displayName || creatorName,
          couponTitle: dto.title,
          price,
          accumulatorId: ticket.id,
          skipEmail: isAccaDesk,
          couponCard:
            !isAccaDesk && price === 0
              ? {
                  totalOdds: Number(ticket.totalOdds),
                  isSubscription: false,
                  legs: dto.selections.map((s) => ({
                    matchDescription: s.matchDescription,
                    prediction: s.prediction,
                    odds: Number(s.odds),
                    matchDate: s.matchDate || null,
                  })),
                }
              : undefined,
        });
      }
      this.resultTrackerService.scheduleLeaderboardRefresh('marketplace-post');
    }

    if (
      (placementNorm === 'subscription' || placementNorm === 'both') &&
      (dto.subscriptionPackageIds?.length ?? 0) > 0
    ) {
      // Included in the VIP plan; marketplace listing is covered for non-subscribers when placement is both.
      await this.subscriptionsService.addCouponToPackages(ticket.id, dto.subscriptionPackageIds!, userId);
      const creator = await this.usersRepo.findOne({ where: { id: userId }, select: ['displayName', 'username'] });
      const creatorName = creator?.displayName || creator?.username || 'Tipster';
      const tipster = await this.tipsterRepo.findOne({
        where: { userId },
        select: ['id', 'displayName'],
      });
      if (tipster) {
        const subscriberUserIds = await this.subscriptionsService.getActiveSubscriberUserIdsForPackages(
          dto.subscriptionPackageIds!,
        );
        await this.notificationsService.notifyUsersOfSubscriptionCoupon({
          recipientUserIds: subscriberUserIds,
          tipsterUserId: userId,
          tipsterDisplayName: tipster.displayName || creatorName,
          couponTitle: dto.title,
          accumulatorId: ticket.id,
          couponCard: {
            totalOdds: Number(ticket.totalOdds),
            legs: dto.selections.map((s) => ({
              matchDescription: s.matchDescription,
              prediction: s.prediction,
              odds: Number(s.odds),
              matchDate: s.matchDate || null,
            })),
          },
        });
      }
      if (await this.telegramVip.isVipRosterUserId(userId)) {
        this.telegramVip
          .postVipCoupon({
            couponId: ticket.id,
            title: dto.title,
            totalOdds: Number(ticket.totalOdds),
            tipsterName: tipster?.displayName || 'VIP',
            legs: dto.selections.map((s) => ({
              matchDescription: s.matchDescription,
              prediction: s.prediction,
              odds: Number(s.odds),
              matchDate: s.matchDate || null,
            })),
            bookmakerKey: ticket.bookmakerKey,
            bookingCode: ticket.bookingCode,
          })
          .catch(() => {});
        // Free channel teaser (no legs) so people can message @wastwagon to join VIP.
        this.telegramChannelService
          .postVipSlipTeaser({
            couponId: ticket.id,
            totalOdds: Number(ticket.totalOdds),
            tipsterName: tipster?.displayName || 'VIP',
          })
          .catch(() => {});
      }
    }

    return this.getById(ticket.id, userId);
  }

  /**
   * Strip pick details for paid marketplace coupons when still pending and viewer is not seller and has not purchased.
   * Once settled (won/lost/void), full picks are public for transparency. Seller / purchasers always see full picks.
   * Internal callers use viewer undefined or forceFullPicks.
   */
  /** Hide share codes for the same viewers who do not see paid legs (prevents free riding). */
  private stripBookingCodeFromPayload(payload: Record<string, unknown>): Record<string, unknown> {
    const next = { ...payload };
    delete next.bookmakerKey;
    delete next.bookingCode;
    delete next.bookingCodeCopyCount;
    return next;
  }

  private async couponIsSubscriptionGated(
    ticketId: number,
    listingRow: PickMarketplace | null,
  ): Promise<boolean> {
    if (listingIsSubscriptionGated(listingRow)) return true;
    return this.subscriptionsService.isCouponLinkedToSubscriptionPackage(ticketId);
  }

  /** Coupon currently (or previously) attached to the public rollover board. */
  private async isRolloverBoardTicket(ticketId: number): Promise<boolean> {
    if (!ticketId) return false;
    const count = await this.rolloverDayRepo.count({ where: { ticketId } });
    return count > 0;
  }

  /**
   * Whether the viewer may see full pick legs and booking code (matches applyCouponPickVisibility rules).
   * Rollover-board coupons: free for any logged-in user (VIP packages stay paid for non-rollover slips).
   */
  private async couponPicksRevealState(
    ticket: AccumulatorTicket,
    listingRow: PickMarketplace | null,
    viewerUserId: number | null | undefined,
    opts?: { forceFullPicks?: boolean; viewerIsAdmin?: boolean },
  ): Promise<{
    revealed: boolean;
    accessViaSubscription?: boolean;
    accessViaRollover?: boolean;
    requiresSubscription: boolean;
  }> {
    const subscriptionGated = await this.couponIsSubscriptionGated(ticket.id, listingRow);
    const onRolloverBoard = subscriptionGated ? await this.isRolloverBoardTicket(ticket.id) : false;
    // Rollover surface is free-with-login; keep VIP gating for coupons not on the board.
    const requiresSubscription = subscriptionGated && !onRolloverBoard;

    if (opts?.forceFullPicks || opts?.viewerIsAdmin) {
      return { revealed: true, requiresSubscription };
    }
    const effectivePrice =
      listingRow && listingRow.status === 'active'
        ? Number(listingRow.price)
        : Number(ticket.price ?? 0);
    if (effectivePrice <= 0 && !requiresSubscription && !onRolloverBoard) {
      return { revealed: true, requiresSubscription };
    }
    const settled = ['won', 'lost', 'void'].includes((ticket.result || 'pending').toLowerCase());
    if (settled) {
      return { revealed: true, requiresSubscription };
    }
    if (viewerUserId == null) {
      return { revealed: false, requiresSubscription };
    }
    if (ticket.userId === viewerUserId) {
      return { revealed: true, requiresSubscription };
    }
    if (onRolloverBoard) {
      return { revealed: true, accessViaRollover: true, requiresSubscription: false };
    }
    const hasSubscriptionAccess = await this.subscriptionsService.hasSubscriptionAccessToCoupon(
      viewerUserId,
      ticket.id,
    );
    if (hasSubscriptionAccess) {
      return { revealed: true, accessViaSubscription: true, requiresSubscription };
    }
    const purchased = await this.purchasedRepo.findOne({
      where: { userId: viewerUserId, accumulatorId: ticket.id },
    });
    if (purchased) {
      return { revealed: true, requiresSubscription };
    }
    return { revealed: false, requiresSubscription };
  }

  private async getBookingCodeCopyCountsByAccumulatorIds(ids: number[]): Promise<Map<number, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.bookingCodeCopyRepo
      .createQueryBuilder('c')
      .select('c.accumulatorId', 'aid')
      .addSelect('COUNT(*)', 'cnt')
      .where('c.accumulatorId IN (:...ids)', { ids })
      .groupBy('c.accumulatorId')
      .getRawMany<{ aid: number; cnt: string }>();
    const m = new Map<number, number>();
    for (const r of rows) {
      m.set(Number(r.aid), Number(r.cnt));
    }
    return m;
  }

  /** Attach copy counts for payloads that expose a booking code (full visibility). */
  private async mergeBookingCodeCopyCountsIntoPayloads(items: Record<string, unknown>[]): Promise<void> {
    const ids = items
      .filter((p) => {
        if (!p.bookmakerKey || !p.bookingCode) return false;
        if (p.picksRevealed === false) return false;
        return true;
      })
      .map((p) => Number((p as { id: number }).id))
      .filter((id) => id > 0);
    if (ids.length === 0) return;
    const counts = await this.getBookingCodeCopyCountsByAccumulatorIds(ids);
    for (const p of items) {
      if (p.bookmakerKey && p.bookingCode && p.picksRevealed !== false) {
        const id = Number((p as { id: number }).id);
        p.bookingCodeCopyCount = counts.get(id) ?? 0;
      }
    }
  }

  /** Owner / internal lists without picksRevealed: attach counts when a booking code exists. */
  private async mergeBookingCodeCopyCountsForTicketsPlain(
    items: Array<Record<string, unknown> & { id: number; bookmakerKey?: string | null; bookingCode?: string | null }>,
  ): Promise<void> {
    const ids = items
      .filter((t) => t.bookmakerKey && t.bookingCode)
      .map((t) => t.id)
      .filter((id) => id > 0);
    if (ids.length === 0) return;
    const counts = await this.getBookingCodeCopyCountsByAccumulatorIds(ids);
    for (const t of items) {
      if (t.bookmakerKey && t.bookingCode) {
        t.bookingCodeCopyCount = counts.get(t.id) ?? 0;
      }
    }
  }

  async recordBookingCodeCopy(userId: number, accumulatorId: number): Promise<{ recorded: boolean; count: number }> {
    const ticket = await this.ticketRepo.findOne({ where: { id: accumulatorId } });
    if (!ticket) throw new NotFoundException('Pick not found');
    if (!ticket.bookmakerKey?.trim() || !ticket.bookingCode?.trim()) {
      throw new BadRequestException('This pick has no booking code to copy.');
    }
    const row = await this.marketplaceRepo.findOne({
      where: { accumulatorId },
      select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount', 'status', 'placement', 'subscriptionPackageId'],
    });
    const state = await this.couponPicksRevealState(ticket, row, userId, {});
    if (!state.revealed) {
      throw new ForbiddenException('You cannot record a copy for a pick you cannot view.');
    }

    let recorded = false;
    try {
      await this.bookingCodeCopyRepo.save(
        this.bookingCodeCopyRepo.create({ accumulatorId, userId }),
      );
      recorded = true;
    } catch (e: any) {
      if (e?.code !== '23505') throw e;
    }
    const count = await this.bookingCodeCopyRepo.count({ where: { accumulatorId } });
    return { recorded, count };
  }

  /**
   * Total unique copiers + display names of copiers who have a tipster profile (for tooltip).
   */
  async getBookingCodeCopiers(
    accumulatorId: number,
    viewerUserId: number | null | undefined,
    viewerIsAdmin?: boolean,
  ): Promise<{ count: number; tipsterNames: string[] }> {
    const ticket = await this.ticketRepo.findOne({ where: { id: accumulatorId } });
    if (!ticket) throw new NotFoundException('Pick not found');
    if (!ticket.bookmakerKey?.trim() || !ticket.bookingCode?.trim()) {
      throw new NotFoundException('No booking code on this pick');
    }
    const row = await this.marketplaceRepo.findOne({
      where: { accumulatorId },
      select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount', 'status', 'placement', 'subscriptionPackageId'],
    });
    const state = await this.couponPicksRevealState(ticket, row, viewerUserId ?? null, {
      viewerIsAdmin: viewerIsAdmin === true,
    });
    if (!state.revealed) {
      throw new ForbiddenException('Booking code is not visible for this pick.');
    }

    const count = await this.bookingCodeCopyRepo.count({ where: { accumulatorId } });

    const nameRows = await this.bookingCodeCopyRepo
      .createQueryBuilder('c')
      .innerJoin(User, 'u', 'u.id = c.userId')
      .innerJoin(Tipster, 'ts', 'ts.userId = u.id')
      .where('c.accumulatorId = :aid', { aid: accumulatorId })
      .select('COALESCE(u.displayName, u.username)', 'name')
      .getRawMany<{ name: string }>();
    const tipsterNames = [...new Set(nameRows.map((r) => r.name).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b),
    );

    return {
      count,
      tipsterNames,
    };
  }

  /** Coarse market family for public preview (does not reveal Home/Away/etc.). */
  private publicMarketFamilyFromPick(p: Record<string, unknown>): string {
    const key = String(p.outcomeKey || p.prediction || '')
      .trim()
      .toLowerCase();
    if (!key || key === '—' || key === 'tip locked') return 'Market tip';
    if (key.includes('btts')) return 'BTTS';
    if (key.includes('over') || key.includes('under') || key.startsWith('o') || key.startsWith('u')) {
      if (key.includes('fh') || key.includes('half') || key.includes('ht')) return '1st Half Goals';
      return 'Goals';
    }
    if (key.includes('dnb') || key.includes('draw no bet')) return 'Draw No Bet';
    if (key.includes('double') || key === 'home_away' || key === 'home_draw' || key === 'draw_away' || key.includes('1x') || key.includes('x2') || key.includes('12')) {
      return 'Double Chance';
    }
    if (key.includes('half') || key.includes('fh') || key.includes('ht')) return '1st Half Winner';
    return 'Match Winner';
  }

  /**
   * Public preview for gated paid picks: teams, league, kickoff, market family, odds.
   * Hides the exact selection label and scores until purchase / reveal.
   */
  private buildRedactedPicksForCoupon(
    picks: Array<Record<string, unknown> & { id?: number }>,
  ): Array<Record<string, unknown>> {
    const list = picks || [];
    return list.map((p, i) => {
      const home =
        (typeof p.homeTeamName === 'string' && p.homeTeamName.trim()) ||
        (typeof p.homeTeam === 'string' && p.homeTeam.trim()) ||
        null;
      const away =
        (typeof p.awayTeamName === 'string' && p.awayTeamName.trim()) ||
        (typeof p.awayTeam === 'string' && p.awayTeam.trim()) ||
        null;
      const fromDesc =
        !home || !away
          ? String(p.matchDescription || '')
              .split(/\s+vs\.?\s+/i)
              .map((s) => s.trim())
          : null;
      const homeTeamName = home || fromDesc?.[0] || null;
      const awayTeamName = away || fromDesc?.[1] || null;
      const matchDescription =
        homeTeamName && awayTeamName
          ? `${homeTeamName} vs ${awayTeamName}`
          : `Selection ${i + 1}`;
      const leagueLabel =
        (typeof p.leagueLabel === 'string' && p.leagueLabel.trim()) ||
        (typeof p.leagueName === 'string' && p.leagueName.trim()) ||
        null;
      const marketLabel = this.publicMarketFamilyFromPick(p);
      return {
        id: p.id,
        redacted: true,
        publicPreview: true,
        matchDescription,
        prediction: marketLabel,
        odds: p.odds ?? null,
        matchDate: p.matchDate ?? null,
        result: 'pending',
        status: 'pending',
        homeScore: null,
        awayScore: null,
        fixtureStatus: null,
        homeTeamName,
        awayTeamName,
        homeTeamLogo: p.homeTeamLogo ?? null,
        awayTeamLogo: p.awayTeamLogo ?? null,
        homeCountryCode: p.homeCountryCode ?? null,
        awayCountryCode: p.awayCountryCode ?? null,
        leagueLabel,
      };
    });
  }

  private async applyCouponPickVisibility(
    payload: Record<string, unknown>,
    ticket: AccumulatorTicket,
    listingRow: PickMarketplace | null,
    viewerUserId?: number | null,
    opts?: { forceFullPicks?: boolean; viewerIsAdmin?: boolean },
  ): Promise<Record<string, unknown>> {
    const state = await this.couponPicksRevealState(ticket, listingRow, viewerUserId, opts);
    if (!state.revealed) {
      return {
        ...this.stripBookingCodeFromPayload(payload),
        picksRevealed: false,
        requiresSubscription: state.requiresSubscription,
        picks: this.buildRedactedPicksForCoupon((payload.picks as Array<{ id?: number }>) || []),
      };
    }
    return {
      ...payload,
      picksRevealed: true,
      requiresSubscription: state.requiresSubscription,
      ...(state.accessViaSubscription ? { accessViaSubscription: true as const } : {}),
      ...(state.accessViaRollover ? { accessViaRollover: true as const } : {}),
    };
  }

  /**
   * Same per-viewer rules as marketplace (free / settled / owner / active subscription / purchase / redacted).
   * Used by the followed-tipster dashboard feed so VIP subscribers are not shown locked cards.
   */
  async applyViewerPickVisibilityForTicket(
    ticket: AccumulatorTicket,
    listingRow: PickMarketplace | null,
    viewerUserId: number,
    picksPayload: unknown[],
  ): Promise<{
    picks: unknown[];
    picksRevealed: boolean;
    requiresSubscription: boolean;
    accessViaSubscription?: boolean;
  }> {
    const applied = await this.applyCouponPickVisibility(
      { picks: picksPayload } as Record<string, unknown>,
      ticket,
      listingRow,
      viewerUserId,
    );
    return {
      picks: (applied.picks as unknown[]) ?? picksPayload,
      picksRevealed: applied.picksRevealed === true,
      requiresSubscription: applied.requiresSubscription === true,
      ...(applied.accessViaSubscription === true ? { accessViaSubscription: true as const } : {}),
    };
  }

  async enrichPicksWithFixtureScores<T extends { picks?: Array<{ fixtureId?: number | null; eventId?: number | null }> }>(tickets: T[]): Promise<T[]> {
    const fixtureIds = [...new Set(tickets.flatMap((t) => (t.picks || []).map((p) => p.fixtureId).filter(Boolean) as number[]))];
    const eventIds = [...new Set(tickets.flatMap((t) => (t.picks || []).map((p) => p.eventId).filter(Boolean) as number[]))];
    const fixtures = fixtureIds.length > 0
      ? await this.fixtureRepo.find({
          where: { id: In(fixtureIds) },
          relations: ['league'],
          select: {
            id: true,
            leagueId: true,
            homeScore: true,
            awayScore: true,
            status: true,
            statusElapsed: true,
            homeTeamLogo: true,
            awayTeamLogo: true,
            homeTeamName: true,
            awayTeamName: true,
            homeCountryCode: true,
            awayCountryCode: true,
            leagueName: true,
            league: { id: true, apiId: true, name: true, country: true, season: true },
          },
        })
      : [];
    const sportEvents = eventIds.length > 0
      ? await this.sportEventRepo.find({ where: { id: In(eventIds) }, select: ['id', 'homeScore', 'awayScore', 'status', 'homeTeamLogo', 'awayTeamLogo', 'homeTeam', 'awayTeam', 'homeCountryCode', 'awayCountryCode'] })
      : [];
    const fixtureMap = new Map(fixtures.map((f) => [f.id, f]));
    const eventMap = new Map(sportEvents.map((e) => [e.id, e]));
    return tickets.map((t) => ({
      ...t,
      picks: (t.picks || []).map((p: any) => {
        const fix = p.fixtureId ? fixtureMap.get(p.fixtureId) : null;
        const evt = p.eventId ? eventMap.get(p.eventId) : null;
        const src = fix || evt;
        const fixAny = src as any;
        const league = fix?.league;
        return {
          ...p,
          homeScore: src?.homeScore ?? null,
          awayScore: src?.awayScore ?? null,
          fixtureStatus: src?.status ?? null,
          fixtureStatusElapsed: fix?.statusElapsed ?? null,
          status: p.result || 'pending',
          homeTeamLogo: fixAny?.homeTeamLogo ?? null,
          awayTeamLogo: fixAny?.awayTeamLogo ?? null,
          homeTeamName: fixAny?.homeTeamName ?? fixAny?.homeTeam ?? null,
          awayTeamName: fixAny?.awayTeamName ?? fixAny?.awayTeam ?? null,
          homeCountryCode: fixAny?.homeCountryCode ?? null,
          awayCountryCode: fixAny?.awayCountryCode ?? null,
          leagueApiId: league?.apiId ?? null,
          leagueSeason: league?.season ?? null,
          leagueCountry: league?.country ?? null,
          leagueLabel: fixAny?.leagueName ?? league?.name ?? null,
        };
      }),
    })) as T[];
  }

  async getById(
    id: number,
    viewerUserId?: number | null,
    opts?: { forceFullPicks?: boolean; viewerIsAdmin?: boolean },
  ) {
    const ticket = await this.ticketRepo.findOne({
      where: { id },
      relations: ['picks'],
    });
    if (!ticket) return null;

    if (isClassicAiHiddenFromPublic() && !opts?.viewerIsAdmin && ticket.userId !== viewerUserId) {
      const ownerTipster = await this.tipsterRepo.findOne({
        where: { userId: ticket.userId },
        select: ['isAi', 'tipsterType', 'username'],
      });
      if (ownerTipster && isClassicAiHiddenFromBrowse(ownerTipster)) {
        return null;
      }
    }
    const [enriched] = await this.enrichPicksWithFixtureScores([ticket]);

    // Include tipster metadata and marketplace row so the detail page has full context
    const row = await this.marketplaceRepo.findOne({
      where: { accumulatorId: id },
      select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount', 'status', 'placement', 'subscriptionPackageId'],
    });
    const [withTipster] = await this.enrichWithTipsterMetadata(
      [enriched],
      row ? [row] : [],
      viewerUserId ?? undefined,
    );
    const base = (withTipster ?? enriched) as Record<string, unknown>;
    const out = await this.applyCouponPickVisibility(base, ticket, row, viewerUserId ?? undefined, opts);
    await this.mergeBookingCodeCopyCountsIntoPayloads([out]);
    return out;
  }

  async getPurchased(userId: number) {
    const purchased = await this.purchasedRepo.find({
      where: { userId },
      order: { purchasedAt: 'DESC' },
    });
    const accIds = purchased.map((p) => p.accumulatorId);
    if (accIds.length === 0) return [];
    const tickets = await this.ticketRepo.find({
      where: { id: In(accIds) },
      relations: ['picks'],
    });
    const enrichedTickets = await this.enrichPicksWithFixtureScores(tickets);
    const rows = await this.marketplaceRepo.find({
      where: { accumulatorId: In(accIds) },
      select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount', 'status', 'placement', 'subscriptionPackageId'],
    });
    const withTipster = await this.enrichWithTipsterMetadata(enrichedTickets, rows, userId);
    const ticketMap = new Map(withTipster.map((t) => [t.id, t]));

    const escrowRows = await this.escrowRepo.find({
      where: { userId, pickId: In(accIds) },
      select: ['pickId', 'status', 'amount', 'updatedAt'],
    });
    const escrowByPick = new Map(escrowRows.map((e) => [e.pickId, e]));

    const out = purchased.map((p) => {
      const esc = escrowByPick.get(p.accumulatorId);
      return {
        ...p,
        pick: ticketMap.get(p.accumulatorId),
        escrowStatus: esc?.status ?? null,
        escrowAmount: esc != null ? Number(esc.amount) : null,
        escrowUpdatedAt: esc?.updatedAt ?? null,
      };
    });
    const pickPayloads = out
      .map((o) => o.pick)
      .filter((x): x is NonNullable<typeof x> => !!x) as Record<string, unknown>[];
    await this.mergeBookingCodeCopyCountsForTicketsPlain(
      pickPayloads as Array<Record<string, unknown> & { id: number; bookmakerKey?: string | null; bookingCode?: string | null }>,
    );
    return out;
  }

  async getMyAccumulators(userId: number, sport?: string) {
    const where: any = { userId };
    if (sport) {
      where.sport = ticketSportFilterValue(sport);
    }
    const tickets = await this.ticketRepo.find({
      where,
      relations: ['picks'],
      order: { createdAt: 'DESC' },
    });
    const enriched = await this.enrichPicksWithFixtureScores(tickets);
    const withSocial = await this.mergeSocialCountsOntoRecords(enriched, userId);
    await this.mergeBookingCodeCopyCountsForTicketsPlain(
      withSocial as unknown as Array<Record<string, unknown> & { id: number; bookmakerKey?: string | null; bookingCode?: string | null }>,
    );
    return withSocial;
  }

  /** Subscription feed: coupons from tipsters the user is subscribed to */
  async getSubscriptionFeed(userId: number, options?: { limit?: number; offset?: number }) {
    const accIds = await this.subscriptionsService.getMySubscriptionCoupons(userId);
    if (accIds.length === 0) return { items: [], total: 0, hasMore: false };

    const tickets = await this.ticketRepo.find({
      where: { id: In(accIds), status: 'active' },
      relations: ['picks'],
      order: { createdAt: 'DESC' },
    });
    const enrichedTickets = await this.enrichPicksWithFixtureScores(tickets);
    const rows = await this.marketplaceRepo.find({
      where: { accumulatorId: In(accIds), status: 'active' },
      select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount'],
    });
    const items = await this.enrichWithTipsterMetadata(enrichedTickets, rows, userId);
    const limit = Math.min(Math.max(options?.limit ?? 20, 1), 100);
    const offset = Math.max(options?.offset ?? 0, 0);
    const paginated = items.slice(offset, offset + limit);
    await this.mergeBookingCodeCopyCountsForTicketsPlain(
      paginated as Array<Record<string, unknown> & { id: number; bookmakerKey?: string | null; bookingCode?: string | null }>,
    );
    return {
      items: paginated,
      total: items.length,
      hasMore: offset + paginated.length < items.length,
    };
  }

  /**
   * Resolve user IDs for marketplace tipster filter: exact username (case-insensitive) or partial username / display name.
   * Returns null when query is empty (caller should not filter). Returns [] when no users match (caller should return no tickets).
   */
  private async resolveUserIdsByTipsterSearch(q: string): Promise<number[] | null> {
    const raw = q.trim().slice(0, 80);
    if (!raw) return null;
    const escaped = raw.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
    const likePat = `%${escaped}%`;
    const rows = await this.usersRepo
      .createQueryBuilder('u')
      .select(['u.id'])
      .where('LOWER(TRIM(u.username)) = LOWER(TRIM(:exact))', { exact: raw })
      .orWhere(`u.username ILIKE :like ESCAPE '\\'`, { like: likePat })
      .orWhere(`COALESCE(u.displayName, '') ILIKE :like ESCAPE '\\'`, { like: likePat })
      .getMany();
    return [...new Set(rows.map((u) => u.id))];
  }

  private applyTipsterFilterToTicketWhere(ticketWhere: Record<string, unknown>, ids: number[] | null): void {
    if (ids === null) return;
    if (ids.length === 0) {
      ticketWhere.userId = -1;
      return;
    }
    if (ids.length === 1) {
      ticketWhere.userId = ids[0];
    } else {
      ticketWhere.userId = In(ids);
    }
  }

  async getMarketplace(
    userId: number,
    includeAllListings = false,
    options?: {
      limit?: number;
      offset?: number;
      sport?: string;
      tipsterUsername?: string;
      tipsterSearch?: string;
      showPending?: boolean;
      showNotStated?: boolean;
      showSettled?: boolean;
      priceFilter?: 'all' | 'free' | 'paid' | 'sold';
      /** Admins see all pick legs on marketplace cards without purchasing. */
      viewerIsAdmin?: boolean;
    },
  ) {
    await this.ensureHouseVipMarketplaceListings();
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
    const offset = Math.max(options?.offset ?? 0, 0);
    const adminFilterMode = options?.showPending !== undefined || options?.showNotStated !== undefined || options?.showSettled !== undefined;
    const pickVisOpts = { viewerIsAdmin: options?.viewerIsAdmin === true };
    const now = new Date();

    // Optimized path for normal user marketplace view (pending + not started only).
    // Keeps admin/diagnostic behavior untouched below.
    if (!adminFilterMode && !includeAllListings) {
      const qb = this.ticketRepo
        .createQueryBuilder('t')
        .innerJoin(PickMarketplace, 'pm', "pm.accumulator_id = t.id AND pm.status = 'active'")
        .where("t.status = 'active'")
        .andWhere("t.result = 'pending'")
        .andWhere(
          `NOT EXISTS (
            SELECT 1
            FROM accumulator_picks ap
            WHERE ap.accumulator_id = t.id
              AND ap.match_date IS NOT NULL
              AND ap.match_date <= :now
          )`,
          { now },
        );

      if (isClassicAiHiddenFromPublic()) {
        qb.andWhere(classicAiMarketplaceTicketExcludeRawSql('t'));
      }
      qb.andWhere(accaDeskPausedMarketplaceTicketExcludeRawSql('t'));

      if (options?.priceFilter === 'free') qb.andWhere(marketplaceOpenFreeListingSql('pm'));
      if (options?.priceFilter === 'paid') qb.andWhere('pm.price > 0');
      if (options?.priceFilter === 'sold') qb.andWhere('pm.purchase_count > 0');

      if (options?.tipsterUsername) {
        const tipsterUser = await this.usersRepo.findOne({
          where: { username: options.tipsterUsername },
          select: ['id'],
        });
        qb.andWhere('t.user_id = :uid', { uid: tipsterUser?.id ?? -1 });
      } else if (options?.tipsterSearch) {
        const ids = await this.resolveUserIdsByTipsterSearch(options.tipsterSearch);
        if (ids != null) {
          if (ids.length === 0) {
            return { items: [], total: 0, hasMore: false };
          }
          qb.andWhere('t.user_id IN (:...ids)', { ids });
        }
      }

      if (options?.sport) {
        qb.andWhere('t.sport = :sport', { sport: ticketSportFilterValue(options.sport) });
      }

      const totalRow = await qb.clone().select('COUNT(DISTINCT t.id)', 'cnt').getRawOne<{ cnt: string }>();
      const total = Number(totalRow?.cnt ?? 0);
      if (total === 0) return { items: [], total: 0, hasMore: false };

      const idRows = await qb
        .clone()
        .select('t.id', 'id')
        .orderBy('t.created_at', 'DESC')
        .offset(offset)
        .limit(limit)
        .getRawMany<{ id: number }>();
      const pageIds = idRows.map((r) => Number(r.id)).filter(Boolean);
      if (pageIds.length === 0) return { items: [], total, hasMore: false };

      const tickets = await this.ticketRepo.find({
        where: { id: In(pageIds) },
        relations: ['picks'],
      });
      const order = new Map(pageIds.map((id, i) => [id, i]));
      tickets.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

      const rows = await this.marketplaceRepo.find({
        where: { accumulatorId: In(pageIds), status: 'active' },
        select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount', 'status', 'placement', 'subscriptionPackageId'],
      });

      const enrichedTickets = await this.enrichPicksWithFixtureScores(tickets);
      const itemsWithMeta = await this.enrichWithTipsterMetadata(enrichedTickets, rows, userId);
      const rowByAccId = new Map(rows.map((r) => [r.accumulatorId, r]));
      const ticketById = new Map(enrichedTickets.map((t) => [t.id, t]));
      const items = await Promise.all(
        itemsWithMeta.map((item) =>
          this.applyCouponPickVisibility(
            item as Record<string, unknown>,
            ticketById.get((item as { id: number }).id)!,
            rowByAccId.get((item as { id: number }).id) ?? null,
            userId,
            pickVisOpts,
          ),
        ),
      );
      await this.mergeBookingCodeCopyCountsIntoPayloads(items as Record<string, unknown>[]);
      return { items, total, hasMore: offset + items.length < total };
    }

    // Always exclude removed listings (status !== 'active'). Removed/deleted coupons not shown.
    const marketplaceWhere = { status: 'active' as const };
    const rows = await this.marketplaceRepo.find({
      where: marketplaceWhere,
      select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount', 'status', 'placement', 'subscriptionPackageId'],
    });
    const rowsFiltered = rows.filter((r) => {
      if (options?.priceFilter === 'free') return Number(r.price) === 0 && !listingIsSubscriptionGated(r);
      if (options?.priceFilter === 'paid') return Number(r.price) > 0;
      if (options?.priceFilter === 'sold') return Number(r.purchaseCount ?? 0) > 0;
      return true;
    });
    const accIds = rowsFiltered.map((r) => r.accumulatorId);
    if (accIds.length === 0) {
      this.logger.debug(`getMarketplace: no active pick_marketplace rows`);
      return { items: [], total: 0, hasMore: false };
    }

    const ticketWhere: any = { id: In(accIds) };
    if (!adminFilterMode && !includeAllListings) {
      ticketWhere.status = 'active';
      ticketWhere.result = 'pending';
    }
    if (options?.tipsterUsername) {
      const tipsterUser = await this.usersRepo.findOne({
        where: { username: options.tipsterUsername },
        select: ['id'],
      });
      ticketWhere.userId = tipsterUser?.id ?? -1;
    } else if (options?.tipsterSearch) {
      const ids = await this.resolveUserIdsByTipsterSearch(options.tipsterSearch);
      this.applyTipsterFilterToTicketWhere(ticketWhere, ids);
    }
    if (options?.sport) {
      ticketWhere.sport = ticketSportFilterValue(options.sport);
    }
    const tickets = await this.ticketRepo.find({
      where: ticketWhere,
      relations: ['picks'],
      order: { createdAt: 'DESC' },
    });
    const enrichedTickets = await this.enrichPicksWithFixtureScores(tickets);
    let validTickets: typeof enrichedTickets;
    if (adminFilterMode) {
      const showPending = options!.showPending !== false;
      const showNotStated = options!.showNotStated !== false;
      const showSettled = options!.showSettled === true;
      validTickets = enrichedTickets.filter((ticket) => {
        if (!ticket.picks || ticket.picks.length === 0) return false;
        const hasStartedFixture = ticket.picks.some((pick: any) => {
          if (!pick.matchDate) return false;
          return new Date(pick.matchDate) <= now;
        });
        const result = (ticket.result || 'pending').toLowerCase();
        const isPending = result === 'pending' && !hasStartedFixture;
        const isNotStated = result === 'pending' && hasStartedFixture;
        const isSettled = ['won', 'lost', 'void'].includes(result);
        return (showPending && isPending) || (showNotStated && isNotStated) || (showSettled && isSettled);
      });
    } else {
      // Non-admin or legacy: filter out coupons where any fixture has already started (unless includeAllListings)
      validTickets = includeAllListings ? enrichedTickets : enrichedTickets.filter((ticket) => {
        if (!ticket.picks || ticket.picks.length === 0) return false;
        const hasStartedFixture = ticket.picks.some((pick: any) => {
          if (!pick.matchDate) return false;
          return new Date(pick.matchDate) <= now;
        });
        return !hasStartedFixture;
      });
    }

    // Hide classic 1-fixture AI from marketplace for everyone except explicit admin includeAll.
    // (Admin filter mode previously skipped the optimized SQL path and leaked these listings.)
    if (isClassicAiHiddenFromPublic() && !includeAllListings) {
      const ownerIds = [...new Set(validTickets.map((t) => t.userId).filter(Boolean))];
      if (ownerIds.length > 0) {
        const tipsterRows = await this.tipsterRepo.find({
          where: { userId: In(ownerIds) },
          select: ['userId', 'isAi', 'tipsterType', 'username'],
        });
        const classicOwnerIds = new Set(
          tipsterRows.filter((row) => isClassicAiHiddenFromBrowse(row)).map((row) => row.userId!),
        );
        if (classicOwnerIds.size > 0) {
          validTickets = validTickets.filter((t) => !classicOwnerIds.has(t.userId));
        }
        const pausedOwnerIds = new Set(
          tipsterRows.filter((row) => isAccaDeskPublishingPaused(row.username)).map((row) => row.userId!),
        );
        if (pausedOwnerIds.size > 0) {
          validTickets = validTickets.filter((t) => !pausedOwnerIds.has(t.userId));
        }
      }
    } else if (!includeAllListings) {
      const ownerIds = [...new Set(validTickets.map((t) => t.userId).filter(Boolean))];
      if (ownerIds.length > 0) {
        const tipsterRows = await this.tipsterRepo.find({
          where: { userId: In(ownerIds) },
          select: ['userId', 'username'],
        });
        const pausedOwnerIds = new Set(
          tipsterRows.filter((row) => isAccaDeskPublishingPaused(row.username)).map((row) => row.userId!),
        );
        if (pausedOwnerIds.size > 0) {
          validTickets = validTickets.filter((t) => !pausedOwnerIds.has(t.userId));
        }
      }
    }

    const total = validTickets.length;
    if (enrichedTickets.length > 0 && validTickets.length === 0) {
      this.logger.debug(`getMarketplace: ${enrichedTickets.length} listings filtered out`);
    }
    const paginated = validTickets.slice(offset, offset + limit);
    const rowByAccId = new Map(rowsFiltered.map((r) => [r.accumulatorId, r]));
    const rowsForPaginated = paginated
      .map((t) => rowByAccId.get(t.id))
      .filter((r): r is PickMarketplace => !!r);
    const itemsWithMeta = await this.enrichWithTipsterMetadata(paginated, rowsForPaginated, userId);
    const ticketById = new Map(paginated.map((t) => [t.id, t]));
    const items = await Promise.all(
      itemsWithMeta.map((item) =>
        this.applyCouponPickVisibility(
          item as Record<string, unknown>,
          ticketById.get((item as { id: number }).id)!,
          rowByAccId.get((item as { id: number }).id) ?? null,
          userId,
          pickVisOpts,
        ),
      ),
    );
    await this.mergeBookingCodeCopyCountsIntoPayloads(items as Record<string, unknown>[]);
    return { items, total, hasMore: offset + items.length < total };
  }

  /**
   * Public marketplace list (no login). Optional filter: freeOnly returns only price=0 coupons.
   */
  async getMarketplacePublicList(options?: {
    limit?: number;
    offset?: number;
    sport?: string;
    freeOnly?: boolean;
    priceFilter?: 'free' | 'paid' | 'sold';
    tipsterSearch?: string;
    viewerUserId?: number;
  }) {
    await this.ensureHouseVipMarketplaceListings();
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
    const offset = Math.max(options?.offset ?? 0, 0);

    const now = new Date();
    const qb = this.ticketRepo
      .createQueryBuilder('t')
      .innerJoin(PickMarketplace, 'pm', "pm.accumulator_id = t.id AND pm.status = 'active'")
      .where("t.status = 'active'")
      .andWhere("t.result = 'pending'")
      .andWhere(
        `NOT EXISTS (
          SELECT 1
          FROM accumulator_picks ap
          WHERE ap.accumulator_id = t.id
            AND ap.match_date IS NOT NULL
            AND ap.match_date <= :now
        )`,
        { now },
      );

    if (isClassicAiHiddenFromPublic()) {
      qb.andWhere(classicAiMarketplaceTicketExcludeRawSql('t'));
    }
    qb.andWhere(accaDeskPausedMarketplaceTicketExcludeRawSql('t'));

    if (options?.priceFilter === 'free' || options?.freeOnly) {
      qb.andWhere(marketplaceOpenFreeListingSql('pm'));
    }
    if (options?.priceFilter === 'paid') {
      qb.andWhere('pm.price > 0');
    }
    if (options?.priceFilter === 'sold') {
      qb.andWhere('pm.purchase_count > 0');
    }
    if (options?.sport) {
      qb.andWhere('t.sport = :sport', { sport: ticketSportFilterValue(options.sport) });
    }
    if (options?.tipsterSearch) {
      const ids = await this.resolveUserIdsByTipsterSearch(options.tipsterSearch);
      if (ids != null) {
        if (ids.length === 0) return { items: [], total: 0, hasMore: false };
        qb.andWhere('t.user_id IN (:...ids)', { ids });
      }
    }

    const totalRow = await qb.clone().select('COUNT(DISTINCT t.id)', 'cnt').getRawOne<{ cnt: string }>();
    const total = Number(totalRow?.cnt ?? 0);
    if (total === 0) return { items: [], total: 0, hasMore: false };

    const idRows = await qb
      .clone()
      .select('t.id', 'id')
      .orderBy('t.created_at', 'DESC')
      .offset(offset)
      .limit(limit)
      .getRawMany<{ id: number }>();
    const pageIds = idRows.map((r) => Number(r.id)).filter(Boolean);
    if (pageIds.length === 0) return { items: [], total, hasMore: false };

    const tickets = await this.ticketRepo.find({
      where: { id: In(pageIds) },
      relations: ['picks'],
    });
    const order = new Map(pageIds.map((id, i) => [id, i]));
    tickets.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const enrichedTickets = await this.enrichPicksWithFixtureScores(tickets);

    const rowsForPaginated = await this.marketplaceRepo.find({
      where: { accumulatorId: In(pageIds), status: 'active' },
      select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount', 'status', 'placement', 'subscriptionPackageId'],
    });

    const itemsWithMeta = await this.enrichWithTipsterMetadata(
      enrichedTickets,
      rowsForPaginated,
      options?.viewerUserId,
    );
    const rowByAccId = new Map(rowsForPaginated.map((r) => [r.accumulatorId, r]));
    const ticketById = new Map(enrichedTickets.map((t) => [t.id, t]));
    const items = await Promise.all(
      itemsWithMeta.map((item) =>
        this.applyCouponPickVisibility(
          item as Record<string, unknown>,
          ticketById.get((item as { id: number }).id)!,
          rowByAccId.get((item as { id: number }).id) ?? null,
          options?.viewerUserId ?? null,
        ),
      ),
    );
    await this.mergeBookingCodeCopyCountsIntoPayloads(items as Record<string, unknown>[]);
    return { items, total, hasMore: offset + items.length < total };
  }

  /** Active marketplace coupons that include a leg on this fixture (public). */
  async getMarketplacePublicForFixture(fixtureId: number, limit = 12, viewerUserId?: number) {
    const lim = Math.min(Math.max(limit, 1), 24);
    const now = new Date();
    const validMarketplaceSubQuery = `
      SELECT pm.accumulator_id FROM pick_marketplace pm
      INNER JOIN accumulator_tickets t ON t.id = pm.accumulator_id AND t.status = 'active' AND t.result = 'pending'
      WHERE pm.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM accumulator_picks ap2
        JOIN fixtures f2 ON f2.id = ap2.fixture_id
        WHERE ap2.accumulator_id = pm.accumulator_id AND f2.match_date <= :now
      )
      ${
        isClassicAiHiddenFromPublic()
          ? `AND NOT EXISTS (
        SELECT 1 FROM tipsters classic_ai_tip
        WHERE classic_ai_tip.user_id = t.user_id
          AND classic_ai_tip.is_ai = true
          AND COALESCE(NULLIF(TRIM(classic_ai_tip.tipster_type), ''), 'ai') = 'ai'
      )`
          : ''
      }
      AND ${accaDeskPausedMarketplaceTicketExcludeRawSql('t')}
    `;

    // Use EXISTS (not JOIN + DISTINCT): Postgres rejects DISTINCT t.id ORDER BY t.created_at
    // unless created_at is in the select list.
    const idRows = await this.dataSource
      .createQueryBuilder()
      .select('t.id', 'id')
      .from('accumulator_tickets', 't')
      .where(
        `EXISTS (
          SELECT 1 FROM accumulator_picks ap
          WHERE ap.accumulator_id = t.id AND ap.fixture_id = :fixtureId
        )`,
        { fixtureId },
      )
      .andWhere(`t.id IN (${validMarketplaceSubQuery})`)
      .setParameter('now', now)
      .orderBy('t.created_at', 'DESC')
      .limit(lim)
      .getRawMany<{ id: number }>();

    const pageIds = idRows.map((r) => Number(r.id)).filter(Boolean);
    if (pageIds.length === 0) return { items: [], total: 0 };

    const totalRow = await this.dataSource
      .createQueryBuilder()
      .select('COUNT(t.id)', 'cnt')
      .from('accumulator_tickets', 't')
      .where(
        `EXISTS (
          SELECT 1 FROM accumulator_picks ap
          WHERE ap.accumulator_id = t.id AND ap.fixture_id = :fixtureId
        )`,
        { fixtureId },
      )
      .andWhere(`t.id IN (${validMarketplaceSubQuery})`)
      .setParameter('now', now)
      .getRawOne<{ cnt: string }>();
    const total = Number(totalRow?.cnt ?? 0);

    const tickets = await this.ticketRepo.find({
      where: { id: In(pageIds) },
      relations: ['picks'],
    });
    const order = new Map(pageIds.map((id, i) => [id, i]));
    tickets.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const enrichedTickets = await this.enrichPicksWithFixtureScores(tickets);

    const rowsForPaginated = await this.marketplaceRepo.find({
      where: { accumulatorId: In(pageIds), status: 'active' },
      select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount', 'status', 'placement', 'subscriptionPackageId'],
    });

    const itemsWithMeta = await this.enrichWithTipsterMetadata(
      enrichedTickets,
      rowsForPaginated,
      viewerUserId,
    );
    const rowByAccId = new Map(rowsForPaginated.map((r) => [r.accumulatorId, r]));
    const ticketById = new Map(enrichedTickets.map((t) => [t.id, t]));
    const items = await Promise.all(
      itemsWithMeta.map((item) =>
        this.applyCouponPickVisibility(
          item as Record<string, unknown>,
          ticketById.get((item as { id: number }).id)!,
          rowByAccId.get((item as { id: number }).id) ?? null,
          viewerUserId ?? null,
        ),
      ),
    );
    await this.mergeBookingCodeCopyCountsIntoPayloads(items as Record<string, unknown>[]);
    return { items, total };
  }

  /**
   * Public coupon by id (no login).
   * - Pending: only free (price 0) coupons with an active marketplace listing (unchanged).
   * - Settled (won/lost/void): any marketplace coupon so guests can see results and tipster quality (drives sign-ups).
   */
  async getByIdPublic(id: number, viewerUserId?: number) {
    try {
      const ticket = await this.ticketRepo.findOne({
        where: { id },
        select: ['id', 'userId', 'isMarketplace', 'result', 'status', 'price'],
      });
      if (!ticket?.isMarketplace) return null;

      if (isClassicAiHiddenFromPublic() && ticket.userId) {
        const ownerTipster = await this.tipsterRepo.findOne({
          where: { userId: ticket.userId },
          select: ['isAi', 'tipsterType', 'username'],
        });
        if (ownerTipster && isClassicAiHiddenFromBrowse(ownerTipster)) {
          return null;
        }
      }

      const row = await this.marketplaceRepo.findOne({
        where: { accumulatorId: id },
        select: ['accumulatorId', 'price', 'status'],
      });

      const settled = ['won', 'lost', 'void'].includes((ticket.result || 'pending').toLowerCase());
      if (settled) {
        return await this.getById(id, viewerUserId);
      }

      if (!row || row.status !== 'active') return null;
      const listingPrice = Number(row.price);
      if (listingPrice !== 0) return null;

      return await this.getById(id, viewerUserId);
    } catch (err) {
      this.logger.warn(`getByIdPublic failed for coupon ${id}: ${(err as Error)?.message ?? err}`);
      return null;
    }
  }

  /** Tipsters who have marketplace coupons (for admin filter dropdown) */
  async getMarketplaceTipsters(): Promise<{ username: string; displayName: string }[]> {
    await this.ensureHouseVipMarketplaceListings();
    const rows = await this.marketplaceRepo
      .createQueryBuilder('pm')
      .select('DISTINCT pm.seller_id', 'sellerId')
      .getRawMany();
    const sellerIds = rows.map((r: any) => r.sellerId).filter(Boolean);
    if (sellerIds.length === 0) return [];
    const users = await this.usersRepo.find({
      where: { id: In(sellerIds) },
      select: ['username', 'displayName'],
      order: { displayName: 'ASC' },
    });
    return users.map((u) => ({ username: u.username, displayName: u.displayName || u.username }));
  }

  /**
   * Backfill marketplace rows for AccaSure1X2 (VIP · both) and SureTwoFold (free · marketplace).
   * Idempotent — marketplace browse calls this so cron lag does not hide desk slips.
   */
  async ensureHouseVipMarketplaceListings(): Promise<number> {
    if (this.houseVipListEnsure) return this.houseVipListEnsure;
    this.houseVipListEnsure = this.ensureDeskMarketplaceListingsInner().finally(() => {
      this.houseVipListEnsure = null;
    });
    return this.houseVipListEnsure;
  }

  private async ensureDeskMarketplaceListingsInner(): Promise<number> {
    const gated = isHouseVipGated();
    const vipListed = await this.ensureTipsterMarketplaceBackfill({
      username: VIP_PACKAGE_OWNER_USERNAME,
      placement: gated ? 'both' : 'marketplace',
      attachVipPackage: gated,
    });
    const freeListed = await this.ensureTipsterMarketplaceBackfill({
      username: VIP_TIPSTER.username,
      tipsterType: VIP_TIPSTER_TYPE,
      placement: 'marketplace',
      attachVipPackage: false,
    });
    return vipListed + freeListed;
  }

  private async ensureTipsterMarketplaceBackfill(opts: {
    username: string;
    tipsterType?: string;
    placement: 'marketplace' | 'both';
    attachVipPackage: boolean;
  }): Promise<number> {
    const tipster = await this.tipsterRepo.findOne({
      where: opts.tipsterType
        ? { username: opts.username, tipsterType: opts.tipsterType }
        : { username: opts.username },
      select: ['userId'],
    });
    if (!tipster?.userId) return 0;

    let packageId: number | null = null;
    if (opts.attachVipPackage) {
      const pkgRows = await this.dataSource.query(
        `SELECT id FROM tipster_subscription_packages
         WHERE tipster_user_id = $1 AND status = 'active'
         ORDER BY created_at ASC
         LIMIT 1`,
        [tipster.userId],
      );
      packageId = Number(pkgRows?.[0]?.id);
      if (!Number.isFinite(packageId) || packageId! < 1) return 0;
    }

    const unlisted = await this.ticketRepo
      .createQueryBuilder('t')
      .leftJoin(PickMarketplace, 'pm', 'pm.accumulator_id = t.id')
      .where('t.userId = :uid', { uid: tipster.userId })
      .andWhere('pm.id IS NULL')
      .select(['t.id', 't.price', 't.isMarketplace'])
      .getMany();
    if (unlisted.length === 0) return 0;

    let listed = 0;
    for (const ticket of unlisted) {
      const existingListing = await this.marketplaceRepo.findOne({
        where: { accumulatorId: ticket.id },
        select: ['id'],
      });
      if (existingListing) continue;
      if (!ticket.isMarketplace) {
        ticket.isMarketplace = true;
        await this.ticketRepo.save(ticket);
      }
      await this.marketplaceRepo.save({
        accumulatorId: ticket.id,
        sellerId: tipster.userId,
        price: 0,
        status: 'active',
        maxPurchases: 999999,
        placement: opts.placement,
        subscriptionPackageId: opts.attachVipPackage ? packageId : null,
      });
      if (opts.attachVipPackage && packageId) {
        await this.subscriptionsService.addCouponToPackages(ticket.id, [packageId], tipster.userId);
      }
      listed += 1;
    }
    if (listed > 0) {
      this.logger.log(
        `Listed ${listed} ${opts.username} ticket(s) on marketplace (placement=${opts.placement})`,
      );
    }
    return listed;
  }

  /** Diagnostic: why marketplace might be empty (admin debugging) */
  async getMarketplaceDiagnostic() {
    const rows = await this.marketplaceRepo.find({
      where: { status: 'active' },
      select: ['accumulatorId', 'price', 'predictionId'],
    });
    const accIds = rows.map((r) => r.accumulatorId);
    if (accIds.length === 0) {
      return { activeListings: 0, reason: 'No active pick_marketplace rows' };
    }
    const tickets = await this.ticketRepo.find({
      where: { id: In(accIds) },
      relations: ['picks'],
      select: ['id', 'title', 'status', 'result', 'userId'],
    });
    const now = new Date();
    const pending = tickets.filter((t) => t.status === 'active' && t.result === 'pending');
    const won = tickets.filter((t) => t.result === 'won').length;
    const lost = tickets.filter((t) => t.result === 'lost').length;
    const byResult = { won, lost, pending: pending.length, cancelled: tickets.length - won - lost - pending.length };
    const afterMatchFilter = pending.filter((t) => {
      if (!t.picks?.length) return false;
      const started = t.picks.some((p: any) => p.matchDate && new Date(p.matchDate) <= now);
      return !started;
    });
    let reason = 'ok';
    if (byResult.won + byResult.lost === tickets.length) reason = 'All picks settled (matches finished)';
    else if (afterMatchFilter.length === 0 && pending.length > 0) reason = 'All pending picks have fixtures that already started';
    else if (pending.length === 0) reason = 'All picks settled or cancelled';
    return {
      activeListings: rows.length,
      ticketsTotal: tickets.length,
      byResult,
      purchasableAfterFilter: afterMatchFilter.length,
      reason,
    };
  }

  /** Reaction + comment counts for marketplace cards (reusable across modules). */
  async loadSocialCountsMap(
    accIds: number[],
    currentUserId?: number,
  ): Promise<Map<number, { reactionCount: number; hasReacted: boolean; commentCount: number }>> {
    const map = new Map<number, { reactionCount: number; hasReacted: boolean; commentCount: number }>();
    if (accIds.length === 0) return map;
    const reactionCountMap = new Map<number, number>();
    const commentCountMap = new Map<number, number>();
    let userReactedSet = new Set<number>();
    const counts = await this.reactionRepo
      .createQueryBuilder('r')
      .select('r.accumulatorId', 'aid')
      .addSelect('COUNT(*)', 'cnt')
      .where('r.accumulatorId IN (:...ids)', { ids: accIds })
      .groupBy('r.accumulatorId')
      .getRawMany();
    counts.forEach((r: { aid: number; cnt: string }) =>
      reactionCountMap.set(Number(r.aid), parseInt(r.cnt, 10)),
    );
    if (currentUserId) {
      const reacted = await this.reactionRepo.find({
        where: { userId: currentUserId, accumulatorId: In(accIds) },
        select: ['accumulatorId'],
      });
      userReactedSet = new Set(reacted.map((r) => r.accumulatorId));
    }
    try {
      const commentCounts = await this.commentRepo
        .createQueryBuilder('c')
        .select('c.accumulatorId', 'aid')
        .addSelect('COUNT(*)', 'cnt')
        .where('c.accumulatorId IN (:...ids)', { ids: accIds })
        .andWhere('c.deletedAt IS NULL')
        .groupBy('c.accumulatorId')
        .getRawMany();
      commentCounts.forEach((r: { aid: number; cnt: string }) =>
        commentCountMap.set(Number(r.aid), parseInt(r.cnt, 10)),
      );
    } catch {
      /* pick_comments table may not exist in older envs */
    }
    for (const id of accIds) {
      map.set(id, {
        reactionCount: reactionCountMap.get(id) ?? 0,
        hasReacted: userReactedSet.has(id),
        commentCount: commentCountMap.get(id) ?? 0,
      });
    }
    return map;
  }

  async mergeSocialCountsOntoRecords<T extends { id: number }>(
    records: T[],
    viewerUserId?: number,
  ): Promise<Array<T & { reactionCount: number; hasReacted: boolean; commentCount: number }>> {
    const accIds = records.map((r) => r.id).filter((id) => id > 0);
    const socialMap = await this.loadSocialCountsMap(accIds, viewerUserId);
    return records.map((r) => {
      const social = socialMap.get(r.id) ?? { reactionCount: 0, hasReacted: false, commentCount: 0 };
      return { ...r, ...social };
    });
  }

  /** Unified method to add tipster rankings, stats, prices, and reactions to tickets */
  private async enrichWithTipsterMetadata(validTickets: AccumulatorTicket[], marketplaceRows: PickMarketplace[], currentUserId?: number) {
    // Get unique tipster IDs
    const tipsterIds = [...new Set(validTickets.map(t => t.userId))];

    // Calculate tipster stats using SQL aggregation (fixes N+1 query)
    const tipsterStatsMap = new Map<
      number,
      { winRate: number; roi: number; totalPicks: number; wonPicks: number; lostPicks: number }
    >();

    const rankByUserId =
      tipsterIds.length > 0 ? await this.tipstersApiService.getLeaderboardRankByUserIdMap() : new Map<number, number>();

    if (tipsterIds.length > 0) {
      const statsQuery = await this.ticketRepo
        .createQueryBuilder('ticket')
        .select('ticket.user_id', 'userId')
        .addSelect('COUNT(*)', 'total')
        .addSelect('SUM(CASE WHEN ticket.result = :won THEN 1 ELSE 0 END)', 'won')
        .addSelect('SUM(CASE WHEN ticket.result = :lost THEN 1 ELSE 0 END)', 'lost')
        .addSelect('COALESCE(SUM(CASE WHEN ticket.result = :won2 THEN ticket.total_odds ELSE 0 END), 0)', 'totalOddsWon')
        .where('ticket.user_id IN (:...tipsterIds)', { tipsterIds })
        .setParameter('won', 'won')
        .setParameter('lost', 'lost')
        .setParameter('won2', 'won')
        .groupBy('ticket.user_id')
        .getRawMany();

      statsQuery.forEach((row: any) => {
        const userId = Number(row.userId);
        const total = Number(row.total) || 0;
        const won = Number(row.won) || 0;
        const lost = Number(row.lost) || 0;
        const settled = won + lost;
        const winRate = settled > 0 ? (won / settled) * 100 : 0;
        const totalOddsWon = Number(row.totalOddsWon) || 0;
        const roi = settled > 0 ? ((totalOddsWon - settled) / settled) * 100 : 0;
        tipsterStatsMap.set(userId, {
          winRate,
          roi,
          totalPicks: total,
          wonPicks: won,
          lostPicks: lost,
        });
      });
    }

    // Get tipster display names and avatars
    const tipsters = await this.usersRepo.find({
      where: { id: In(tipsterIds) },
      select: ['id', 'displayName', 'username', 'avatar', 'isVerified'],
    });
    const tipsterMap = new Map(tipsters.map(t => [t.id, t]));

    const tipsterRowsForAi =
      tipsterIds.length > 0
        ? await this.tipsterRepo.find({
            where: { userId: In(tipsterIds) },
            select: ['userId', 'isAi', 'tipsterType'],
          })
        : [];
    const isAiByUserId = new Map<number, boolean>(
      tipsterRowsForAi.filter((row) => row.userId != null).map((row) => [row.userId!, !!row.isAi]),
    );
    const tipsterTypeByUserId = new Map<number, string | null>(
      tipsterRowsForAi.filter((row) => row.userId != null).map((row) => [row.userId!, row.tipsterType ?? null]),
    );

    // Create price & purchase count maps
    const priceMap = new Map(marketplaceRows.map(r => [r.accumulatorId, Number(r.price)]));
    const purchaseCountMap = new Map(marketplaceRows.map(r => [r.accumulatorId, r.purchaseCount || 0]));
    const viewCountMap = new Map(marketplaceRows.map(r => [r.accumulatorId, r.viewCount || 0]));

    // Review aggregates per coupon (avg rating + count)
    const reviewMap = new Map<number, { avg: number; count: number }>();
    const accIdsForReview = validTickets.map(t => t.id);
    if (accIdsForReview.length > 0) {
      try {
        const revRows: Array<{ coupon_id: number; avg: string; cnt: string }> = await this.dataSource.query(
          `SELECT coupon_id, AVG(rating)::numeric(3,1) AS avg, COUNT(*) AS cnt
           FROM coupon_reviews WHERE coupon_id = ANY($1) GROUP BY coupon_id`,
          [accIdsForReview],
        );
        revRows.forEach((r) => reviewMap.set(Number(r.coupon_id), { avg: Number(r.avg), count: Number(r.cnt) }));
      } catch { /* coupon_reviews table may not exist yet in older envs */ }
    }

    const accIds = validTickets.map((t) => t.id);
    const socialMap = await this.loadSocialCountsMap(accIds, currentUserId);

    // Enrich tickets with tipster data
    return validTickets.map(ticket => {
      const tipster = tipsterMap.get(ticket.userId);
      const stats = tipsterStatsMap.get(ticket.userId) || { winRate: 0, roi: 0, totalPicks: 0, wonPicks: 0, lostPicks: 0 };
      const globalRank = rankByUserId.get(ticket.userId) ?? null;

      return {
        ...ticket,
        isFreeVip: isFreeVipTipster(tipster?.username, tipsterTypeByUserId.get(ticket.userId)),
        price: priceMap.get(ticket.id) ?? ticket.price,
        purchaseCount: purchaseCountMap.get(ticket.id) ?? 0,
        viewCount: viewCountMap.get(ticket.id) ?? 0,
        reactionCount: socialMap.get(ticket.id)?.reactionCount ?? 0,
        hasReacted: socialMap.get(ticket.id)?.hasReacted ?? false,
        commentCount: socialMap.get(ticket.id)?.commentCount ?? 0,
        avgRating: reviewMap.get(ticket.id)?.avg ?? null,
        reviewCount: reviewMap.get(ticket.id)?.count ?? null,
        tipster: tipster ? {
          id: tipster.id,
          displayName: tipster.displayName,
          username: tipster.username,
          avatarUrl: tipster.avatar,
          isAi: isAiByUserId.get(ticket.userId) ?? false,
          tipsterType: tipsterTypeByUserId.get(ticket.userId) ?? null,
          isVerified: !!tipster.isVerified,
          winRate: Math.round(stats.winRate * 10) / 10,
          roi: Math.round(stats.roi * 10) / 10,
          totalPicks: stats.totalPicks,
          wonPicks: stats.wonPicks,
          lostPicks: stats.lostPicks,
          rank: globalRank,
        } : null,
      };
    });
  }

  /**
   * Homepage “Free Tip of the Day”: active free marketplace coupons that have not kicked off,
   * from tipsters with positive ROI, ranked by hit rate then ROI. One coupon per tipster.
   */
  async getFreeTipsOfTheDay(
    viewerUserId?: number,
    limit = 4,
    sport?: string,
  ): Promise<{ items: Record<string, unknown>[] }> {
    const take = Math.min(Math.max(limit, 1), 8);
    const now = new Date();
    const rollover = isFreeVipEnabled() ? await this.queryRolloverFreeVipTicket(sport) : null;
    const pinned = isFreeVipEnabled()
      ? await this.queryPinnedFreeVipTicketIds(now, sport, rollover ? [rollover.userId] : [])
      : { ids: [], userIds: [] };
    const pinnedIds = rollover ? [rollover.id, ...pinned.ids.filter((id) => id !== rollover.id)] : pinned.ids;
    const pinnedUserIds = rollover ? [rollover.userId, ...pinned.userIds] : pinned.userIds;
    const rankedIds = await this.queryRankedFreeHomepageTicketIds(
      now,
      LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING,
      take,
      sport,
      pinnedUserIds,
    );
    const ticketIds = [...pinnedIds, ...rankedIds.filter((id) => !pinnedIds.includes(id))];
    if (!ticketIds.length) return { items: [] };

    const tickets = await this.ticketRepo.find({
      where: { id: In(ticketIds) },
      relations: ['picks'],
    });
    const byId = new Map(tickets.map((t) => [t.id, t]));
    const ordered = ticketIds.map((id) => byId.get(id)).filter((t): t is AccumulatorTicket => !!t);
    if (!ordered.length) return { items: [] };

    const rows = await this.marketplaceRepo.find({
      where: { accumulatorId: In(ordered.map((t) => t.id)), status: 'active' },
      select: ['accumulatorId', 'price', 'purchaseCount', 'viewCount'],
    });
    const enriched = await this.enrichPicksWithFixtureScores(ordered);
    const items = await this.enrichWithTipsterMetadata(enriched, rows, viewerUserId);
    await this.mergeBookingCodeCopyCountsForTicketsPlain(
      items as Array<Record<string, unknown> & { id: number }>,
    );
    if (rollover) {
      for (const item of items as Array<Record<string, unknown> & { id: number }>) {
        if (item.id !== rollover.id) continue;
        item.isFreeVip = true;
        if (rollover.dayNumber) {
          item.rolloverDay = rollover.dayNumber;
          item.rolloverPlanDays = ROLLOVER_PLAN_DAYS;
        }
      }
    }
    return { items: items as Record<string, unknown>[] };
  }

  /**
   * AccaSure1X2's 7-day rollover coupon, always pinned first in Free VIP: the active run's latest
   * pending day (shown even after kickoff), else the most recent rollover day with a ticket,
   * else AccaSure1X2's latest slip.
   */
  private async queryRolloverFreeVipTicket(
    sport?: string,
  ): Promise<{ id: number; userId: number; dayNumber: number | null } | null> {
    const sportFilter = sport ? 'AND t.sport = $1' : '';
    const params = sport ? [ticketSportFilterValue(sport)] : [];
    const rows: Array<{ id: number | string; user_id: number | string; day_number: number | string }> =
      await this.ticketRepo.query(
        `SELECT t.id, t.user_id, rd.day_number
           FROM rollover_days rd
           JOIN rollover_runs rr ON rr.id = rd.run_id
           JOIN accumulator_tickets t ON t.id = rd.ticket_id
           JOIN tipsters ts ON ts.user_id = t.user_id
          WHERE t.status NOT IN ('cancelled', 'removed', 'deleted')
            AND LOWER(ts.username) IN (${vipRosterUsernameSqlList()}) ${sportFilter}
          ORDER BY (rr.status = 'active' AND t.result = 'pending') DESC,
                   (rr.status = 'active') DESC,
                   rd.run_id DESC,
                   rd.day_number DESC
          LIMIT 1`,
        params,
      );
    const row = rows[0];
    if (row) return { id: Number(row.id), userId: Number(row.user_id), dayNumber: Number(row.day_number) };

    const latest: Array<{ id: number | string; user_id: number | string }> = await this.ticketRepo.query(
      `SELECT t.id, t.user_id
         FROM accumulator_tickets t
         JOIN tipsters ts ON ts.user_id = t.user_id
        WHERE t.status NOT IN ('cancelled', 'removed', 'deleted')
          AND t.is_marketplace = true
          AND LOWER(ts.username) IN (${vipRosterUsernameSqlList()}) ${sportFilter}
        ORDER BY (t.result = 'pending') DESC, t.created_at DESC
        LIMIT 1`,
      params,
    );
    if (!latest[0]) return null;
    return { id: Number(latest[0].id), userId: Number(latest[0].user_id), dayNumber: null };
  }

  /**
   * Free VIP desks (VIP roster + Sure · Two-Fold): latest open free slip per desk that has not kicked off.
   * Pinned ahead of the ranked list with no ROI / settled-count bar.
   */
  private async queryPinnedFreeVipTicketIds(
    now: Date,
    sport?: string,
    excludeUserIds: number[] = [],
  ): Promise<{ ids: number[]; userIds: number[] }> {
    const qb = this.ticketRepo
      .createQueryBuilder('t')
      .innerJoin(PickMarketplace, 'pm', `pm.accumulator_id = t.id AND pm.status = 'active' AND ${marketplaceOpenFreeListingSql('pm')}`)
      .innerJoin(Tipster, 'ts', 'ts.user_id = t.user_id')
      .where("t.status = 'active'")
      .andWhere("t.result = 'pending'")
      .andWhere('t.is_marketplace = true')
      .andWhere(`(LOWER(ts.username) IN (${vipRosterUsernameSqlList()}) OR ts.tipster_type = :vipDesk)`, {
        vipDesk: VIP_TIPSTER_TYPE,
      })
      .andWhere(
        `NOT EXISTS (
          SELECT 1 FROM accumulator_picks ap
          WHERE ap.accumulator_id = t.id
            AND ap.match_date IS NOT NULL
            AND ap.match_date <= :now
        )`,
        { now },
      );
    if (sport) {
      qb.andWhere('t.sport = :sport', { sport: ticketSportFilterValue(sport) });
    }
    if (excludeUserIds.length > 0) {
      qb.andWhere('t.user_id NOT IN (:...excludeUserIds)', { excludeUserIds });
    }
    const pausedDesks = accaDeskPausedUsernames();
    if (pausedDesks.length > 0) {
      qb.andWhere(accaDeskPausedPublicExcludeSql('ts'), { accaDeskPaused: pausedDesks });
    }
    const rows = await qb
      .select('t.id', 'id')
      .addSelect('t.user_id', 'userId')
      .addSelect(`CASE WHEN LOWER(ts.username) IN (${vipRosterUsernameSqlList()}) THEN 0 ELSE 1 END`, 'desk_order')
      .orderBy('desk_order', 'ASC')
      .addOrderBy('t.created_at', 'DESC')
      .limit(40)
      .getRawMany<{ id: string | number; userId: string | number }>();

    const ids: number[] = [];
    const userIds: number[] = [];
    for (const row of rows) {
      const userId = Number(row.userId);
      const id = Number(row.id);
      if (!userId || !id || userIds.includes(userId)) continue;
      userIds.push(userId);
      ids.push(id);
    }
    return { ids, userIds };
  }

  private async queryRankedFreeHomepageTicketIds(
    now: Date,
    minSettled: number,
    limit: number,
    sport?: string,
    excludeUserIds: number[] = [],
  ): Promise<number[]> {
    const qb = this.ticketRepo
      .createQueryBuilder('t')
      .innerJoin(PickMarketplace, 'pm', `pm.accumulator_id = t.id AND pm.status = 'active' AND ${marketplaceOpenFreeListingSql('pm')}`)
      .innerJoin(Tipster, 'ts', 'ts.user_id = t.user_id')
      .where("t.status = 'active'")
      .andWhere("t.result = 'pending'")
      .andWhere('t.is_marketplace = true')
      .andWhere('(ts.tipster_type IS NULL OR ts.tipster_type <> :vipDesk)', { vipDesk: VIP_TIPSTER_TYPE })
      .andWhere('ts.roi > 0')
      .andWhere('(ts.total_wins + ts.total_losses) >= :minSettled', { minSettled })
      .andWhere(
        `NOT EXISTS (
          SELECT 1 FROM accumulator_picks ap
          WHERE ap.accumulator_id = t.id
            AND ap.match_date IS NOT NULL
            AND ap.match_date <= :now
        )`,
        { now },
      );

    if (sport) {
      qb.andWhere('t.sport = :sport', { sport: ticketSportFilterValue(sport) });
    }

    if (excludeUserIds.length > 0) {
      qb.andWhere('t.user_id NOT IN (:...excludeUserIds)', { excludeUserIds });
    }

    if (isClassicAiHiddenFromPublic()) {
      qb.andWhere(classicAiPublicExcludeRawSql('ts'));
    }
    const pausedDesks = accaDeskPausedUsernames();
    if (pausedDesks.length > 0) {
      qb.andWhere(accaDeskPausedPublicExcludeSql('ts'), { accaDeskPaused: pausedDesks });
    }

    const rows = await qb
      .select('t.id', 'id')
      .addSelect('t.user_id', 'userId')
      .addSelect('(ts.total_wins + ts.total_losses)', 'settled_count')
      .orderBy('ts.win_rate', 'DESC')
      .addOrderBy('ts.roi', 'DESC')
      .addOrderBy('settled_count', 'DESC')
      .addOrderBy('t.created_at', 'DESC')
      .limit(Math.max(limit * 40, 80))
      .getRawMany<{ id: string | number; userId: string | number }>();

    const seenUsers = new Set<number>();
    const ids: number[] = [];
    for (const row of rows) {
      const userId = Number(row.userId);
      const id = Number(row.id);
      if (!userId || !id || seenUsers.has(userId)) continue;
      seenUsers.add(userId);
      ids.push(id);
      if (ids.length >= limit) break;
    }
    return ids;
  }

  /** Popular upcoming events: fixtures with most picks in coupons that are on marketplace and not started. Only fixtures that have odds. Aligned with marketplace. */
  async getPopularEvents(limit = 6) {
    const now = new Date();
    // Only count picks from coupons that are (1) listed on marketplace and (2) have no fixture started yet
    const validMarketplaceSubQuery = `
      SELECT pm.accumulator_id FROM pick_marketplace pm
      WHERE pm.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM accumulator_picks ap2
        JOIN fixtures f2 ON f2.id = ap2.fixture_id
        WHERE ap2.accumulator_id = pm.accumulator_id AND f2.match_date <= :now
      )
    `;
    const rows = await this.dataSource
      .createQueryBuilder()
      .select('ap.fixture_id', 'fixtureId')
      .addSelect('COUNT(DISTINCT ap.id)', 'tipCount')
      .addSelect('f.home_team_name', 'homeTeam')
      .addSelect('f.away_team_name', 'awayTeam')
      .addSelect('f.home_team_logo', 'homeTeamLogo')
      .addSelect('f.away_team_logo', 'awayTeamLogo')
      .addSelect('f.home_country_code', 'homeCountryCode')
      .addSelect('f.away_country_code', 'awayCountryCode')
      .addSelect('f.league_name', 'leagueName')
      .addSelect('f.match_date', 'matchDate')
      .from('accumulator_picks', 'ap')
      .innerJoin('fixtures', 'f', 'f.id = ap.fixture_id')
      .innerJoin('fixture_odds', 'fo', 'fo.fixture_id = f.id')
      .where('ap.fixture_id IS NOT NULL')
      .andWhere(`ap.accumulator_id IN (${validMarketplaceSubQuery})`)
      .setParameter('now', now)
      .andWhere('f.match_date > :now', { now })
      .andWhere('f.status IN (:...statuses)', { statuses: ['NS', 'TBD'] })
      .groupBy('ap.fixture_id')
      .addGroupBy('f.id')
      .addGroupBy('f.home_team_name')
      .addGroupBy('f.away_team_name')
      .addGroupBy('f.home_team_logo')
      .addGroupBy('f.away_team_logo')
      .addGroupBy('f.home_country_code')
      .addGroupBy('f.away_country_code')
      .addGroupBy('f.league_name')
      .addGroupBy('f.match_date')
      .addOrderBy('COUNT(*)', 'DESC')
      .limit(limit)
      .getRawMany();

    return rows.map((r: any) => ({
      fixtureId: Number(r.fixtureId),
      homeTeam: r.homeTeam,
      awayTeam: r.awayTeam,
      homeTeamLogo: r.homeTeamLogo ?? null,
      awayTeamLogo: r.awayTeamLogo ?? null,
      homeCountryCode: r.homeCountryCode ?? null,
      awayCountryCode: r.awayCountryCode ?? null,
      leagueName: r.leagueName,
      matchDate: r.matchDate,
      tipCount: parseInt(r.tipCount, 10) || 0,
    }));
  }

  /**
   * Count marketplace listings that are actually "live" (available to buy):
   * active listing + coupon active/pending + no fixture started. Matches getMarketplace filter.
   */
  async getLiveMarketplaceCount(): Promise<number> {
    const hideClassic = isClassicAiHiddenFromPublic()
      ? `AND ${classicAiMarketplaceTicketExcludeRawSql('t')}`
      : '';
    const hidePausedDesks = `AND ${accaDeskPausedMarketplaceTicketExcludeRawSql('t')}`;
    const validSubQuery = `
      SELECT pm.accumulator_id FROM pick_marketplace pm
      INNER JOIN accumulator_tickets t ON t.id = pm.accumulator_id AND t.status = 'active' AND t.result = 'pending'
      WHERE pm.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM accumulator_picks ap
        JOIN fixtures f ON f.id = ap.fixture_id
        WHERE ap.accumulator_id = pm.accumulator_id AND f.match_date <= NOW()
      )
      ${hideClassic}
      ${hidePausedDesks}
    `;
    const result = await this.dataSource
      .createQueryBuilder()
      .select('COUNT(DISTINCT sq.accumulator_id)', 'cnt')
      .from(`(${validSubQuery})`, 'sq')
      .getRawOne<{ cnt: string }>();
    return parseInt(result?.cnt ?? '0', 10);
  }

  /**
   * Gross buyer stakes released from escrow on wins (before platform fee). Transparency only.
   */
  async getTotalGrossWinningEscrowReleased(): Promise<number> {
    const result = await this.escrowRepo
      .createQueryBuilder('e')
      .select('COALESCE(SUM(e.amount), 0)', 'total')
      .where("e.status = 'released'")
      .getRawOne<{ total: string }>();
    return Number(Number(result?.total ?? 0).toFixed(2));
  }

  /**
   * Net GHS credited to tipster wallets from pick settlements (type payout, after platform fee).
   * Matches settlement.service wallet credits — this is the real "paid out to tipsters" figure.
   */
  async getTotalNetTipsterPayouts(): Promise<number> {
    const result = await this.walletTxRepo
      .createQueryBuilder('w')
      .select('COALESCE(SUM(w.amount), 0)', 'total')
      .where("w.type = 'payout'")
      .andWhere("w.status = 'completed'")
      .andWhere('w.amount > 0')
      .getRawOne<{ total: string }>();
    return Number(Number(result?.total ?? 0).toFixed(2));
  }

  /** Marketplace purchases only (coupon was listed on pick_marketplace). */
  async getMarketplacePurchaseCount(): Promise<number> {
    const result = await this.dataSource.query(
      `SELECT COUNT(*)::int AS cnt
       FROM user_purchased_picks up
       INNER JOIN pick_marketplace pm ON pm.accumulator_id = up.accumulator_id`,
    );
    return Number(result[0]?.cnt ?? 0);
  }

  /** Purchase protection: buyer escrow refunded after a lost/void marketplace pick. */
  async getTotalMarketplaceBuyerRefunds(): Promise<{ totalGhs: number; count: number }> {
    const rows = await this.dataSource.query(
      `SELECT COALESCE(SUM(ef.amount), 0)::float AS total, COUNT(*)::int AS cnt
       FROM escrow_funds ef
       INNER JOIN pick_marketplace pm ON pm.accumulator_id = ef.pick_id
       WHERE ef.status = 'refunded'`,
    );
    const row = rows[0] ?? {};
    return {
      totalGhs: Number(Number(row.total ?? 0).toFixed(2)),
      count: Number(row.cnt ?? 0),
    };
  }

  /** Settled marketplace coupons only (won + lost) for a public win rate that matches the marketplace. */
  async getMarketplaceSettledWinLoss(): Promise<{ won: number; lost: number }> {
    const hideClassic = isClassicAiHiddenFromPublic()
      ? `AND ${classicAiMarketplaceTicketExcludeRawSql('t')}`
      : '';
    const hidePausedDesks = `AND ${accaDeskPausedMarketplaceTicketExcludeRawSql('t')}`;
    const rows = await this.dataSource.query(
      `SELECT
         (SELECT COUNT(DISTINCT t.id)::int FROM accumulator_tickets t
          INNER JOIN pick_marketplace pm ON pm.accumulator_id = t.id
          WHERE t.result = 'won' ${hideClassic} ${hidePausedDesks}) AS won,
         (SELECT COUNT(DISTINCT t.id)::int FROM accumulator_tickets t
          INNER JOIN pick_marketplace pm ON pm.accumulator_id = t.id
          WHERE t.result = 'lost' ${hideClassic} ${hidePausedDesks}) AS lost`,
    );
    const row = rows[0] ?? {};
    return { won: Number(row.won ?? 0), lost: Number(row.lost ?? 0) };
  }

  /** Public stats for homepage - no auth required */
  async getPublicStats() {
    const [
      apiSettingsRow,
      activeTipstersCount,
      liveMarketplaceCount,
      marketplacePurchaseCount,
      netTipsterPayouts,
      grossWinningEscrow,
      { won: wonMarketplace, lost: lostMarketplace },
      buyerRefunds,
    ] = await Promise.all([
      this.apiSettingsRepo.findOne({ where: { id: 1 } }),
      this.tipsterRepo
        .createQueryBuilder('t')
        .where('t.isActive = :active', { active: true })
        .andWhere(
          isClassicAiHiddenFromPublic()
            ? `(${classicAiPublicExcludeRawSql('t')})`
            : 'TRUE',
        )
        .andWhere(accaDeskPausedPublicExcludeRawSql('t'))
        .getCount(),
      this.getLiveMarketplaceCount(),
      this.getMarketplacePurchaseCount(),
      this.getTotalNetTipsterPayouts(),
      this.getTotalGrossWinningEscrowReleased(),
      this.getMarketplaceSettledWinLoss(),
      this.getTotalMarketplaceBuyerRefunds(),
    ]);
    const settled = wonMarketplace + lostMarketplace;
    const winRate = settled > 0 ? Math.round((wonMarketplace / settled) * 100) : 0;
    const platformCommissionPercent = clampPlatformCommissionPercent(apiSettingsRow?.platformCommissionRate);
    return {
      verifiedTipsters: activeTipstersCount,
      /** Same scope as coupons archive “Total settled” (all-time): marketplace-listed, won + lost. */
      totalPicks: settled,
      settledWon: wonMarketplace,
      settledLost: lostMarketplace,
      activePicks: liveMarketplaceCount,
      successfulPurchases: marketplacePurchaseCount,
      winRate,
      /** Net to tipsters after platform commission (wallet payout credits). */
      totalPaidOut: netTipsterPayouts,
      /** Gross buyer stakes on winning settlements (not net tipster pay). */
      grossWinningStakesGhs: grossWinningEscrow,
      purchaseProtectionRefundsGhs: buyerRefunds.totalGhs,
      purchaseProtectionRefundCount: buyerRefunds.count,
      /** All counts above are marketplace-scoped where noted in metricNotes. */
      statsScope: 'marketplace' as const,
      platformCommissionPercent,
      metricNotes: {
        verifiedTipsters: 'Active public tipsters (classic 1-fixture AI excluded while hidden)',
        totalPicks: 'Marketplace picks settled won+lost excluding hidden classic AI (matches /accumulators/archive)',
        settledWon: 'Marketplace picks settled won',
        settledLost: 'Marketplace picks settled lost',
        activePicks: 'Live buyable listings (active + pending result + no started fixture)',
        successfulPurchases: 'user_purchased_picks joined to pick_marketplace',
        winRate: 'Marketplace-listed picks: won / (won + lost)',
        totalPaidOut: 'SUM(wallet_transactions.amount) type=payout, status=completed, amount>0',
        grossWinningStakesGhs: 'SUM(escrow_funds.amount) where status=released',
        purchaseProtectionRefundsGhs: 'SUM(escrow_funds.amount) status=refunded on marketplace picks',
        purchaseProtectionRefundCount: 'COUNT escrow_funds status=refunded on marketplace picks',
      },
    };
  }

  async getMarketplacePublic(limit = 4, viewerUserId?: number) {
    const rows = await this.marketplaceRepo.find({
      where: { status: 'active' },
      select: ['accumulatorId', 'price', 'purchaseCount', 'placement', 'subscriptionPackageId'],
      order: { purchaseCount: 'DESC' },
      take: limit,
    });
    const accIds = rows.map((r) => r.accumulatorId);
    if (accIds.length === 0) return [];
    const tickets = await this.ticketRepo
      .createQueryBuilder('t')
      .leftJoinAndSelect('t.picks', 'picks')
      .where('t.id IN (:...accIds)', { accIds })
      .andWhere("t.status = 'active'")
      .andWhere("t.result = 'pending'")
      .getMany();

    const enrichedTickets = await this.enrichPicksWithFixtureScores(tickets);

    const now = new Date();
    let validTickets = enrichedTickets.filter((ticket: any) => {
      if (!ticket.picks || ticket.picks.length === 0) return false;
      const hasStartedFixture = ticket.picks.some((pick: any) => {
        if (!pick.matchDate) return false;
        return new Date(pick.matchDate) <= now;
      });
      return !hasStartedFixture;
    });

    if (isClassicAiHiddenFromPublic() && validTickets.length > 0) {
      const ownerIds = [...new Set(validTickets.map((t) => t.userId).filter(Boolean))];
      if (ownerIds.length > 0) {
        const tipsterRows = await this.tipsterRepo.find({
          where: { userId: In(ownerIds) },
          select: ['userId', 'isAi', 'tipsterType', 'username'],
        });
        const classicOwnerIds = new Set(
          tipsterRows.filter((row) => isClassicAiHiddenFromBrowse(row)).map((row) => row.userId!),
        );
        if (classicOwnerIds.size > 0) {
          validTickets = validTickets.filter((t) => !classicOwnerIds.has(t.userId));
        }
        const pausedOwnerIds = new Set(
          tipsterRows.filter((row) => isAccaDeskPublishingPaused(row.username)).map((row) => row.userId!),
        );
        if (pausedOwnerIds.size > 0) {
          validTickets = validTickets.filter((t) => !pausedOwnerIds.has(t.userId));
        }
      }
    } else if (validTickets.length > 0) {
      const ownerIds = [...new Set(validTickets.map((t) => t.userId).filter(Boolean))];
      if (ownerIds.length > 0) {
        const tipsterRows = await this.tipsterRepo.find({
          where: { userId: In(ownerIds) },
          select: ['userId', 'username'],
        });
        const pausedOwnerIds = new Set(
          tipsterRows.filter((row) => isAccaDeskPublishingPaused(row.username)).map((row) => row.userId!),
        );
        if (pausedOwnerIds.size > 0) {
          validTickets = validTickets.filter((t) => !pausedOwnerIds.has(t.userId));
        }
      }
    }

    const featured = await this.enrichWithTipsterMetadata(validTickets, rows, viewerUserId);
    await this.mergeBookingCodeCopyCountsForTicketsPlain(
      featured as Array<Record<string, unknown> & { id: number; bookmakerKey?: string | null; bookingCode?: string | null }>,
    );

    const rowByAccId = new Map(rows.map((r) => [r.accumulatorId, r]));
    const ticketById = new Map(validTickets.map((t) => [t.id, t]));
    return Promise.all(
      featured.map((item) =>
        this.applyCouponPickVisibility(
          item as Record<string, unknown>,
          ticketById.get((item as { id: number }).id)!,
          rowByAccId.get((item as { id: number }).id) ?? null,
          viewerUserId ?? null,
        ),
      ),
    );
  }

  /**
   * Optional archive date window (UTC calendar days, YYYY-MM-DD).
   * Filters by `updated_at` (typically settlement / last touch) on settled coupons.
   */
  private resolveArchiveDateRange(from?: string, to?: string): { fromUtc?: Date; toExclusiveUtc?: Date } {
    const f = from?.trim();
    const t = to?.trim();
    if (!f && !t) return {};
    const ymd = /^\d{4}-\d{2}-\d{2}$/;
    if (!f || !t || !ymd.test(f) || !ymd.test(t)) {
      throw new BadRequestException('Invalid from/to: use YYYY-MM-DD together, or omit both for all time.');
    }
    const [fy, fm, fd] = f.split('-').map((x) => parseInt(x, 10));
    const [ty, tm, td] = t.split('-').map((x) => parseInt(x, 10));
    const fromUtc = new Date(Date.UTC(fy, fm - 1, fd, 0, 0, 0, 0));
    const toExclusiveUtc = new Date(Date.UTC(ty, tm - 1, td + 1, 0, 0, 0, 0));
    if (toExclusiveUtc.getTime() < fromUtc.getTime()) {
      throw new BadRequestException('from must be on or before to.');
    }
    return { fromUtc, toExclusiveUtc };
  }

  /** Public archive: settled (won/lost) marketplace coupons, most recent first. Includes global counts (not page-limited). */
  async getMarketplaceArchive(options?: {
    limit?: number;
    offset?: number;
    from?: string;
    to?: string;
    viewerUserId?: number;
  }) {
    await this.ensureHouseVipMarketplaceListings();
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    const offset = Math.max(options?.offset ?? 0, 0);
    const { fromUtc, toExclusiveUtc } = this.resolveArchiveDateRange(options?.from, options?.to);

    const statsQb = this.ticketRepo
      .createQueryBuilder('t')
      .select('COUNT(t.id)', 'cnt')
      .addSelect(`COALESCE(SUM(CASE WHEN t.result = 'won' THEN 1 ELSE 0 END), 0)`, 'won')
      .addSelect(`COALESCE(SUM(CASE WHEN t.result = 'lost' THEN 1 ELSE 0 END), 0)`, 'lost')
      .addSelect(
        `COALESCE(SUM(CASE WHEN t.result = 'won' THEN (t.totalOdds - 1) ELSE -1 END), 0)`,
        'profitUnits',
      )
      .addSelect('COALESCE(AVG(t.totalOdds), 0)', 'avgOdds')
      .where('t.result IN (:...r)', { r: ['won', 'lost'] })
      .andWhere('EXISTS (SELECT 1 FROM pick_marketplace pm WHERE pm.accumulator_id = t.id)');
    if (isClassicAiHiddenFromPublic()) {
      statsQb.andWhere(classicAiMarketplaceTicketExcludeRawSql('t'));
    }
    statsQb.andWhere(accaDeskPausedMarketplaceTicketExcludeRawSql('t'));
    if (fromUtc) {
      statsQb.andWhere('t.updatedAt >= :fromUtc', { fromUtc });
    }
    if (toExclusiveUtc) {
      statsQb.andWhere('t.updatedAt < :toExclusiveUtc', { toExclusiveUtc });
    }

    const countRow = await statsQb.getRawOne<Record<string, string | number | null | undefined>>();

    const num = (v: unknown) => Number(v ?? 0);
    const total = num(countRow?.cnt);
    const wonTotal = num(countRow?.won);
    const lostTotal = num(countRow?.lost);
    const profitUnits = num(countRow?.profitunits ?? countRow?.profitUnits);
    const avgOddsRaw = num(countRow?.avgodds ?? countRow?.avgOdds);
    const settledForRoi = wonTotal + lostTotal;
    const combinedRoi = settledForRoi > 0 ? Math.round((profitUnits / settledForRoi) * 1000) / 10 : 0;
    const avgCouponOdds = Math.round(avgOddsRaw * 100) / 100;

    if (total === 0) {
      return {
        items: [],
        total: 0,
        wonTotal: 0,
        lostTotal: 0,
        combinedRoi: 0,
        netProfitUnits: 0,
        avgCouponOdds: 0,
        hasMore: false,
        from: options?.from?.trim() || null,
        to: options?.to?.trim() || null,
      };
    }

    const listQb = this.ticketRepo
      .createQueryBuilder('t')
      .leftJoinAndSelect('t.picks', 'picks')
      .where('t.result IN (:...r)', { r: ['won', 'lost'] })
      .andWhere('EXISTS (SELECT 1 FROM pick_marketplace pm WHERE pm.accumulator_id = t.id)');
    if (isClassicAiHiddenFromPublic()) {
      listQb.andWhere(classicAiMarketplaceTicketExcludeRawSql('t'));
    }
    listQb.andWhere(accaDeskPausedMarketplaceTicketExcludeRawSql('t'));
    if (fromUtc) {
      listQb.andWhere('t.updatedAt >= :fromUtc', { fromUtc });
    }
    if (toExclusiveUtc) {
      listQb.andWhere('t.updatedAt < :toExclusiveUtc', { toExclusiveUtc });
    }
    const tickets = await listQb.orderBy('t.updatedAt', 'DESC').skip(offset).take(limit).getMany();

    const pageIds = tickets.map((t) => t.id);
    const rows = pageIds.length
      ? await this.marketplaceRepo.find({
          where: { accumulatorId: In(pageIds) },
          select: ['accumulatorId', 'price', 'purchaseCount', 'placement', 'subscriptionPackageId', 'status'],
        })
      : [];

    const enrichedTickets = await this.enrichPicksWithFixtureScores(tickets);
    const itemsWithMeta = await this.enrichWithTipsterMetadata(enrichedTickets, rows, options?.viewerUserId);
    const rowByAccId = new Map(rows.map((r) => [r.accumulatorId, r]));
    const ticketById = new Map(enrichedTickets.map((t) => [t.id, t]));
    const items = await Promise.all(
      itemsWithMeta.map((item) =>
        this.applyCouponPickVisibility(
          item as Record<string, unknown>,
          ticketById.get((item as { id: number }).id)!,
          rowByAccId.get((item as { id: number }).id) ?? null,
          options?.viewerUserId ?? null,
        ),
      ),
    );
    await this.mergeBookingCodeCopyCountsIntoPayloads(items as Record<string, unknown>[]);
    return {
      items,
      total,
      wonTotal,
      lostTotal,
      combinedRoi,
      netProfitUnits: Math.round(profitUnits * 100) / 100,
      avgCouponOdds,
      hasMore: offset + items.length < total,
      from: options?.from?.trim() || null,
      to: options?.to?.trim() || null,
    };
  }

  async purchase(buyerId: number, accumulatorId: number) {
    return this.dataSource.transaction(async (manager) => {
        const ticketRepo = manager.getRepository(AccumulatorTicket);
        const marketplaceRepo = manager.getRepository(PickMarketplace);
        const purchasedRepo = manager.getRepository(UserPurchasedPick);
        const escrowRepo = manager.getRepository(EscrowFund);

        const ticket = await ticketRepo.findOne({
          where: { id: accumulatorId },
          relations: ['picks'],
        });
        if (!ticket) throw new NotFoundException('Pick not found');
        if (ticket.status !== 'active') throw new BadRequestException('Pick is not available');
        if (ticket.result !== 'pending') throw new BadRequestException('Pick has already settled');

        const listing = await marketplaceRepo.findOne({
          where: { accumulatorId, status: 'active' },
        });
        if (!listing) throw new NotFoundException('Pick not listed on marketplace');

        const subscriptionGated =
          listingIsSubscriptionGated(listing) ||
          (await this.subscriptionsService.isCouponLinkedToSubscriptionPackage(accumulatorId));
        if (subscriptionGated) {
          throw new ForbiddenException(
            'This pick is included with a VIP subscription. Subscribe to unlock it.',
          );
        }

        const existing = await purchasedRepo.findOne({
          where: { userId: buyerId, accumulatorId },
        });
        if (existing) throw new BadRequestException('You have already purchased this pick');

        const price = Number(listing.price);
        if (price > 0) {
          await this.walletService.debit(
            buyerId,
            price,
            'purchase',
            `pick-${accumulatorId}`,
            `Purchase: ${couponUserFacingRef(accumulatorId, ticket.title)}`,
            manager,
          );
          try {
            await escrowRepo.save({
              userId: buyerId,
              pickId: accumulatorId,
              amount: price,
              reference: `pick-${accumulatorId}`,
              status: 'held',
            });
          } catch (escrowErr: any) {
            if (escrowErr?.code === '23505') {
              this.logger.warn(`Duplicate escrow for user ${buyerId} pick ${accumulatorId} (race). Refunding debit.`);
              await this.walletService.credit(buyerId, price, 'refund', `pick-${accumulatorId}-refund`, 'Refund: duplicate purchase attempt', manager);
              throw new BadRequestException('You have already purchased this pick. Please refresh the page.');
            }
            throw escrowErr;
          }
        }

        try {
          await purchasedRepo.save({
            userId: buyerId,
            accumulatorId,
            purchasePrice: price,
          });
        } catch (purchErr: any) {
          if (purchErr?.code === '23505' && price > 0) {
            await this.walletService.credit(buyerId, price, 'refund', `pick-${accumulatorId}-refund`, 'Refund: duplicate purchase attempt', manager);
          }
          if (purchErr?.code === '23505') {
            throw new BadRequestException('You have already purchased this pick. Please refresh the page.');
          }
          throw purchErr;
        }

      listing.purchaseCount += 1;
      await marketplaceRepo.save(listing);

      // Credit referrer on buyer's first paid purchase (fire-and-forget, non-blocking)
      if (price > 0) {
        this.referralsService.creditOnFirstPurchase(buyerId).catch(() => {});
      }

      // In-app notification; receipt email is sendPurchaseConfirmation (premium template, always sent)
      this.notificationsService.create({
        userId: buyerId,
        type: 'purchase',
        title: 'Purchase Complete',
        message: `Your purchase is complete. It is pending settlement — refunded if the pick loses.`,
        link: `/my-purchases`,
        icon: 'cart',
        sendEmail: false,
        metadata: { pickId: String(accumulatorId), pickTitle: ticket.title || '' },
      }).catch(() => { });

      this.usersRepo
        .findOne({ where: { id: buyerId }, select: ['email'] })
        .then((buyer) => {
          if (buyer?.email) {
            this.emailService
              .sendPurchaseConfirmation(buyer.email, price, accumulatorId, ticket.title)
              .catch(() => {});
          }
        })
        .catch(() => {});

      const sellerId = ticket.userId;
      if (sellerId && sellerId !== buyerId) {
        this.notificationsService.create({
          userId: sellerId,
          type: 'coupon_sold',
          title: 'Pick Sold',
          message:
            price > 0
              ? `Someone purchased your pick for GHS ${price.toFixed(2)}. Funds will be released to your wallet when the pick settles.`
              : `Someone unlocked your free pick.`,
          link: '/my-picks',
          icon: 'cart',
          sendEmail: true,
          metadata: { pickId: String(accumulatorId), pickTitle: ticket.title || '' },
        }).catch(() => { });
      }

      return this.getById(accumulatorId, buyerId, { forceFullPicks: true });
    });
  }

  async react(userId: number, accumulatorId: number): Promise<{ success: boolean }> {
    if (userId == null || accumulatorId == null) {
      throw new BadRequestException('User and accumulator required');
    }
    const ticket = await this.ticketRepo.findOne({ where: { id: accumulatorId } });
    if (!ticket) throw new NotFoundException('Pick not found');
    const existing = await this.reactionRepo.findOne({ where: { userId, accumulatorId } });
    if (existing) return { success: true };
    try {
      await this.reactionRepo.save({ userId, accumulatorId, type: 'like' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const stack = err instanceof Error ? err.stack : undefined;
      this.logger.error(`react failed for accumulator ${accumulatorId}: ${message}${stack ? `\n${stack}` : ''}`);
      throw new InternalServerErrorException(
        'Reaction could not be saved. If this persists, ensure migration 041_pick_reactions_created_at has been run.',
      );
    }
    return { success: true };
  }

  async unreact(userId: number, accumulatorId: number): Promise<{ success: boolean }> {
    await this.reactionRepo.delete({ userId, accumulatorId });
    return { success: true };
  }

  async getPickSocialSummary(
    accumulatorId: number,
    viewerUserId?: number,
  ): Promise<{ reactionCount: number; hasReacted: boolean; commentCount: number }> {
    const ticket = await this.ticketRepo.findOne({ where: { id: accumulatorId } });
    if (!ticket) throw new NotFoundException('Pick not found');
    const map = await this.loadSocialCountsMap([accumulatorId], viewerUserId);
    return map.get(accumulatorId) ?? { reactionCount: 0, hasReacted: false, commentCount: 0 };
  }

  /** Batch social counts for up to 80 pick ids (marketplace grids). */
  async getPickSocialSummaryBatch(
    ids: number[],
    viewerUserId?: number,
  ): Promise<Record<string, { reactionCount: number; hasReacted: boolean; commentCount: number }>> {
    const unique = [...new Set(ids.filter((id) => Number.isFinite(id) && id > 0))].slice(0, 80);
    const map = await this.loadSocialCountsMap(unique, viewerUserId);
    const out: Record<string, { reactionCount: number; hasReacted: boolean; commentCount: number }> = {};
    for (const id of unique) {
      out[String(id)] = map.get(id) ?? { reactionCount: 0, hasReacted: false, commentCount: 0 };
    }
    return out;
  }

  private mapPickCommentRow(
    r: {
      id: number;
      body: string;
      createdAt: Date;
      userId: number;
      displayName: string;
      avatarUrl: string | null;
      parentId?: number | null;
    },
    viewerUserId: number,
  ) {
    return {
      id: Number(r.id),
      body: r.body,
      createdAt: r.createdAt,
      parentId: r.parentId != null ? Number(r.parentId) : null,
      isOwn: Number(r.userId) === viewerUserId,
      user: {
        id: Number(r.userId),
        displayName: r.displayName || 'User',
        avatarUrl: r.avatarUrl ?? null,
      },
    };
  }

  private static readonly PICK_COMMENT_MAX_DEPTH = 4;
  private static readonly PICK_COMMENT_THREAD_NOTIFY_CAP = 25;

  private async getPickCommentDepth(comment: PickComment): Promise<number> {
    let depth = 1;
    let parentId = comment.parentId;
    while (parentId) {
      depth += 1;
      const parent = await this.commentRepo.findOne({
        where: { id: parentId, deletedAt: IsNull() },
        select: ['id', 'parentId'],
      });
      if (!parent) break;
      parentId = parent.parentId;
    }
    return depth;
  }

  private buildNestedPickCommentReplies(
    parentId: number,
    byParent: Map<
      number,
      Array<{
        id: number;
        body: string;
        createdAt: Date;
        userId: number;
        displayName: string;
        avatarUrl: string | null;
        parentId: number;
      }>
    >,
    viewerUserId: number,
  ): PickCommentTreeNode[] {
    return (byParent.get(parentId) ?? []).map((row) => {
      const id = Number(row.id);
      return {
        ...this.mapPickCommentRow({ ...row, parentId: Number(row.parentId) }, viewerUserId),
        replies: this.buildNestedPickCommentReplies(id, byParent, viewerUserId),
      };
    });
  }

  private async loadPickCommentRowsGrouped(accumulatorId: number): Promise<{
    roots: Array<{
      id: number;
      body: string;
      createdAt: Date;
      userId: number;
      displayName: string;
      avatarUrl: string | null;
      parentId: number | null;
    }>;
    byParent: Map<
      number,
      Array<{
        id: number;
        body: string;
        createdAt: Date;
        userId: number;
        displayName: string;
        avatarUrl: string | null;
        parentId: number;
      }>
    >;
    total: number;
  }> {
    const rows = await this.commentRepo
      .createQueryBuilder('c')
      .innerJoin(User, 'u', 'u.id = c.userId')
      .where('c.accumulator_id = :aid', { aid: accumulatorId })
      .andWhere('c.deleted_at IS NULL')
      .select('c.id', 'id')
      .addSelect('c.body', 'body')
      .addSelect('c.created_at', 'createdAt')
      .addSelect('c.user_id', 'userId')
      .addSelect('c.parent_id', 'parentId')
      .addSelect('COALESCE(u.display_name, u.username)', 'displayName')
      .addSelect('u.avatar', 'avatarUrl')
      .orderBy('c.created_at', 'ASC')
      .getRawMany<{
        id: number;
        body: string;
        createdAt: Date;
        userId: number;
        parentId: number | null;
        displayName: string;
        avatarUrl: string | null;
      }>();

    const roots: Array<{
      id: number;
      body: string;
      createdAt: Date;
      userId: number;
      displayName: string;
      avatarUrl: string | null;
      parentId: number | null;
    }> = [];
    const byParent = new Map<
      number,
      Array<{
        id: number;
        body: string;
        createdAt: Date;
        userId: number;
        displayName: string;
        avatarUrl: string | null;
        parentId: number;
      }>
    >();

    for (const row of rows) {
      const mapped = {
        id: Number(row.id),
        body: row.body,
        createdAt: row.createdAt,
        userId: Number(row.userId),
        displayName: row.displayName,
        avatarUrl: row.avatarUrl ?? null,
        parentId: row.parentId != null ? Number(row.parentId) : null,
      };
      if (mapped.parentId == null) {
        roots.push(mapped);
      } else {
        const list = byParent.get(mapped.parentId) ?? [];
        list.push({ ...mapped, parentId: mapped.parentId });
        byParent.set(mapped.parentId, list);
      }
    }

    return { roots, byParent, total: rows.length };
  }

  async pollPickComments(
    accumulatorId: number,
    viewerUserId: number,
    afterId: number,
  ): Promise<{
    items: Array<{
      id: number;
      body: string;
      createdAt: Date;
      parentId: number | null;
      isOwn: boolean;
      user: { id: number; displayName: string; avatarUrl: string | null };
    }>;
    total: number;
  }> {
    const ticket = await this.ticketRepo.findOne({ where: { id: accumulatorId } });
    if (!ticket) throw new NotFoundException('Pick not found');
    const after = Math.max(0, Math.floor(afterId));
    const total = await this.commentRepo.count({
      where: { accumulatorId, deletedAt: IsNull() },
    });
    if (after <= 0) {
      return { items: [], total };
    }
    try {
      const rows = await this.commentRepo
        .createQueryBuilder('c')
        .innerJoin(User, 'u', 'u.id = c.userId')
        .where('c.accumulator_id = :aid', { aid: accumulatorId })
        .andWhere('c.deleted_at IS NULL')
        .andWhere('c.id > :afterId', { afterId: after })
        .select('c.id', 'id')
        .addSelect('c.body', 'body')
        .addSelect('c.created_at', 'createdAt')
        .addSelect('c.user_id', 'userId')
        .addSelect('c.parent_id', 'parentId')
        .addSelect('COALESCE(u.display_name, u.username)', 'displayName')
        .addSelect('u.avatar', 'avatarUrl')
        .orderBy('c.id', 'ASC')
        .limit(40)
        .getRawMany<{
          id: number;
          body: string;
          createdAt: Date;
          userId: number;
          parentId: number | null;
          displayName: string;
          avatarUrl: string | null;
        }>();
      return {
        items: rows.map((r) =>
          this.mapPickCommentRow(
            {
              id: Number(r.id),
              body: r.body,
              createdAt: r.createdAt,
              userId: Number(r.userId),
              displayName: r.displayName,
              avatarUrl: r.avatarUrl,
              parentId: r.parentId != null ? Number(r.parentId) : null,
            },
            viewerUserId,
          ),
        ),
        total,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`pollPickComments failed for accumulator ${accumulatorId}: ${message}`);
      throw err;
    }
  }

  private async notifyPickCommentMentions(
    actorUserId: number,
    ticket: AccumulatorTicket,
    body: string,
  ): Promise<void> {
    const usernames = extractMentionUsernames(body);
    if (usernames.length === 0) return;

    const lowerNames = usernames.map((u) => u.toLowerCase());
    const mentioned = await this.usersRepo
      .createQueryBuilder('u')
      .where('LOWER(u.username) IN (:...names)', { names: lowerNames })
      .select(['u.id', 'u.username', 'u.displayName'])
      .getMany();

    if (mentioned.length === 0) return;

    const actor = await this.usersRepo.findOne({
      where: { id: actorUserId },
      select: ['displayName', 'username'],
    });
    const actorName = actor?.displayName || actor?.username || 'Someone';
    const pickLabel = (ticket.title || 'a pick').slice(0, 72);
    const link = `/coupons/${ticket.id}`;

    for (const user of mentioned) {
      if (user.id === actorUserId) continue;
      await this.notificationsService.create({
        userId: user.id,
        type: 'pick_comment_mention',
        title: 'You were mentioned in a comment',
        message: `${actorName} mentioned you on "${pickLabel}"`,
        link,
        icon: 'comment',
        sendEmail: true,
        metadata: {
          pickId: String(ticket.id),
          pickTitle: ticket.title?.trim() || pickLabel,
          pickLabel,
          actorName,
          actorUserId: String(actorUserId),
        },
      });
    }
  }

  private async notifyPickCommentActivity(
    actorUserId: number,
    ticket: AccumulatorTicket,
    parent: PickComment | null,
  ): Promise<void> {
    const recipients = new Set<number>();
    if (ticket.userId !== actorUserId) recipients.add(ticket.userId);
    if (parent && parent.userId !== actorUserId) recipients.add(parent.userId);

    const participantRows = await this.commentRepo
      .createQueryBuilder('c')
      .select('DISTINCT c.user_id', 'userId')
      .where('c.accumulator_id = :aid', { aid: ticket.id })
      .andWhere('c.deleted_at IS NULL')
      .andWhere('c.user_id != :actorId', { actorId: actorUserId })
      .limit(AccumulatorsService.PICK_COMMENT_THREAD_NOTIFY_CAP)
      .getRawMany<{ userId: number }>();
    const commentParticipantIds = new Set<number>();
    participantRows.forEach((r) => {
      if (r.userId) {
        const uid = Number(r.userId);
        commentParticipantIds.add(uid);
        recipients.add(uid);
      }
    });

    const reactorIds = new Set<number>();
    const reactorRows = await this.reactionRepo
      .createQueryBuilder('r')
      .select('DISTINCT r.user_id', 'userId')
      .where('r.accumulator_id = :aid', { aid: ticket.id })
      .andWhere('r.user_id != :actorId', { actorId: actorUserId })
      .limit(AccumulatorsService.PICK_COMMENT_THREAD_NOTIFY_CAP)
      .getRawMany<{ userId: number }>();
    reactorRows.forEach((r) => {
      if (r.userId) {
        const uid = Number(r.userId);
        reactorIds.add(uid);
        recipients.add(uid);
      }
    });

    if (recipients.size === 0) return;

    const actor = await this.usersRepo.findOne({
      where: { id: actorUserId },
      select: ['displayName', 'username'],
    });
    const actorName = actor?.displayName || actor?.username || 'Someone';
    const pickLabel = (ticket.title || 'your pick').slice(0, 72);
    const link = `/coupons/${ticket.id}`;

    for (const recipientId of recipients) {
      let type:
        | 'pick_comment'
        | 'pick_comment_reply'
        | 'pick_comment_thread'
        | 'pick_comment_reaction' = 'pick_comment_thread';
      let title = 'New comment on a thread you joined';
      let message = `${actorName} commented on "${pickLabel}"`;

      if (recipientId === ticket.userId) {
        type = 'pick_comment';
        title = 'New comment on your pick';
        message = `${actorName} commented on "${pickLabel}"`;
      } else if (parent && recipientId === parent.userId) {
        type = 'pick_comment_reply';
        title = 'New reply to your comment';
        message = `${actorName} replied on "${pickLabel}"`;
      } else if (reactorIds.has(recipientId) && !commentParticipantIds.has(recipientId)) {
        type = 'pick_comment_reaction';
        title = 'New comment on a pick you liked';
        message = `${actorName} commented on "${pickLabel}"`;
      }

      await this.notificationsService.create({
        userId: recipientId,
        type,
        title,
        message,
        link,
        icon: 'comment',
        sendEmail: true,
        metadata: {
          pickId: String(ticket.id),
          pickTitle: ticket.title?.trim() || pickLabel,
          pickLabel,
          actorName,
          actorUserId: String(actorUserId),
        },
      });
    }
  }

  async getPickReactions(
    accumulatorId: number,
    limit = 20,
  ): Promise<{ total: number; users: Array<{ id: number; displayName: string; avatarUrl: string | null }> }> {
    const ticket = await this.ticketRepo.findOne({ where: { id: accumulatorId } });
    if (!ticket) throw new NotFoundException('Pick not found');
    const total = await this.reactionRepo.count({ where: { accumulatorId } });
    const rows = await this.reactionRepo
      .createQueryBuilder('r')
      .innerJoin(User, 'u', 'u.id = r.userId')
      .where('r.accumulatorId = :aid', { aid: accumulatorId })
      .select('u.id', 'id')
      .addSelect('COALESCE(u.displayName, u.username)', 'displayName')
      .addSelect('u.avatar', 'avatarUrl')
      .orderBy('r.createdAt', 'DESC')
      .limit(Math.min(Math.max(limit, 1), 50))
      .getRawMany<{ id: number; displayName: string; avatarUrl: string | null }>();
    return {
      total,
      users: rows.map((r) => ({
        id: Number(r.id),
        displayName: r.displayName || 'User',
        avatarUrl: r.avatarUrl ?? null,
      })),
    };
  }

  async listPickComments(
    accumulatorId: number,
    viewerUserId: number,
    opts?: { limit?: number; beforeId?: number },
  ): Promise<{
    items: Array<{
      id: number;
      body: string;
      createdAt: Date;
      parentId: number | null;
      isOwn: boolean;
      user: { id: number; displayName: string; avatarUrl: string | null };
      replies: Array<{
        id: number;
        body: string;
        createdAt: Date;
        parentId: number | null;
        isOwn: boolean;
        user: { id: number; displayName: string; avatarUrl: string | null };
      }>;
    }>;
    total: number;
    hasMore: boolean;
  }> {
    const ticket = await this.ticketRepo.findOne({ where: { id: accumulatorId } });
    if (!ticket) throw new NotFoundException('Pick not found');
    const limit = Math.min(Math.max(opts?.limit ?? 25, 1), 50);
    try {
      const { roots, byParent, total } = await this.loadPickCommentRowsGrouped(accumulatorId);
      let rootPage = [...roots].sort((a, b) => Number(b.id) - Number(a.id));
      if (opts?.beforeId) {
        rootPage = rootPage.filter((r) => Number(r.id) < opts.beforeId!);
      }
      const hasMore = rootPage.length > limit;
      const slice = hasMore ? rootPage.slice(0, limit) : rootPage;
      return {
        items: slice.map((r) => {
          const id = Number(r.id);
          return {
            ...this.mapPickCommentRow({ ...r, parentId: null }, viewerUserId),
            replies: this.buildNestedPickCommentReplies(id, byParent, viewerUserId),
          };
        }),
        total,
        hasMore,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`listPickComments failed for accumulator ${accumulatorId}: ${message}`);
      if (/pick_comments|relation.*does not exist|column.*does not exist/i.test(message)) {
        throw new InternalServerErrorException(
          'Comments are not available yet. Run migrations 093_pick_comments and 094_pick_comments_snake_case_timestamps.',
        );
      }
      throw err;
    }
  }

  async createPickComment(
    userId: number,
    accumulatorId: number,
    body: string,
    parentId?: number,
  ): Promise<{
    id: number;
    body: string;
    createdAt: Date;
    parentId: number | null;
    isOwn: true;
    user: { id: number; displayName: string; avatarUrl: string | null };
  }> {
    const ticket = await this.ticketRepo.findOne({ where: { id: accumulatorId } });
    if (!ticket) throw new NotFoundException('Pick not found');
    const sanitized = sanitizeText(body, 500).trim();
    if (!sanitized) throw new BadRequestException('Comment cannot be empty');
    const filtered = filterPickCommentContent(sanitized);
    if (filtered.blocked) throw new BadRequestException(filtered.reason || 'Comment not allowed');

    let parentComment: PickComment | null = null;
    if (parentId != null && Number.isFinite(parentId)) {
      parentComment = await this.commentRepo.findOne({
        where: { id: parentId, accumulatorId, deletedAt: IsNull() },
      });
      if (!parentComment) throw new BadRequestException('Comment you are replying to was not found');
      const parentDepth = await this.getPickCommentDepth(parentComment);
      if (parentDepth >= AccumulatorsService.PICK_COMMENT_MAX_DEPTH) {
        throw new BadRequestException('Maximum reply depth reached');
      }
    }

    const recentCount = await this.commentRepo
      .createQueryBuilder('c')
      .where('c.userId = :uid', { uid: userId })
      .andWhere('c.createdAt > NOW() - INTERVAL \'1 minute\'')
      .getCount();
    if (recentCount >= 8) {
      throw new BadRequestException('You are commenting too quickly. Please wait a moment.');
    }

    const saved = await this.commentRepo.save(
      this.commentRepo.create({
        userId,
        accumulatorId,
        body: sanitized,
        parentId: parentComment?.id ?? null,
      }),
    );
    const user = await this.usersRepo.findOne({ where: { id: userId }, select: ['id', 'displayName', 'username', 'avatar'] });

    void this.notifyPickCommentActivity(userId, ticket, parentComment).catch((err) => {
      this.logger.warn(`pick comment notification failed: ${err instanceof Error ? err.message : err}`);
    });
    void this.notifyPickCommentMentions(userId, ticket, sanitized).catch((err) => {
      this.logger.warn(`pick comment mention notification failed: ${err instanceof Error ? err.message : err}`);
    });

    return {
      id: saved.id,
      body: saved.body,
      createdAt: saved.createdAt,
      parentId: saved.parentId,
      isOwn: true,
      user: {
        id: userId,
        displayName: user?.displayName || user?.username || 'User',
        avatarUrl: user?.avatar ?? null,
      },
    };
  }

  async adminListPickComments(opts?: {
    limit?: number;
    offset?: number;
    accumulatorId?: number;
  }): Promise<{
    items: Array<{
      id: number;
      body: string;
      createdAt: Date;
      accumulatorId: number;
      parentId: number | null;
      pickTitle: string;
      user: { id: number; displayName: string; username: string };
    }>;
    total: number;
    hasMore: boolean;
  }> {
    const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 100);
    const offset = Math.max(opts?.offset ?? 0, 0);
    const qb = this.commentRepo
      .createQueryBuilder('c')
      .innerJoin(User, 'u', 'u.id = c.userId')
      .innerJoin(AccumulatorTicket, 't', 't.id = c.accumulatorId')
      .where('c.deleted_at IS NULL');
    if (opts?.accumulatorId) {
      qb.andWhere('c.accumulator_id = :aid', { aid: opts.accumulatorId });
    }
    const total = await qb.getCount();
    const rows = await qb
      .select('c.id', 'id')
      .addSelect('c.body', 'body')
      .addSelect('c.created_at', 'createdAt')
      .addSelect('c.accumulator_id', 'accumulatorId')
      .addSelect('t.title', 'pickTitle')
      .addSelect('c.user_id', 'userId')
      .addSelect('COALESCE(u.display_name, u.username)', 'displayName')
      .addSelect('u.username', 'username')
      .orderBy('c.created_at', 'DESC')
      .offset(offset)
      .limit(limit + 1)
      .getRawMany<{
        id: number;
        body: string;
        createdAt: Date;
        accumulatorId: number;
        parentId: number | null;
        pickTitle: string;
        userId: number;
        displayName: string;
        username: string;
      }>();
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: slice.map((r) => ({
        id: Number(r.id),
        body: r.body,
        createdAt: r.createdAt,
        accumulatorId: Number(r.accumulatorId),
        parentId: r.parentId != null ? Number(r.parentId) : null,
        pickTitle: r.pickTitle || `Pick #${r.accumulatorId}`,
        user: {
          id: Number(r.userId),
          displayName: r.displayName || r.username || 'User',
          username: r.username || '',
        },
      })),
      total,
      hasMore,
    };
  }

  async deletePickComment(
    userId: number,
    accumulatorId: number,
    commentId: number,
    isAdmin: boolean,
  ): Promise<{ success: boolean }> {
    const comment = await this.commentRepo.findOne({ where: { id: commentId, accumulatorId } });
    if (!comment || comment.deletedAt) throw new NotFoundException('Comment not found');
    if (comment.userId !== userId && !isAdmin) {
      throw new ForbiddenException('You can only delete your own comments');
    }
    const now = new Date();
    await this.dataSource.query(
      `WITH RECURSIVE subtree AS (
         SELECT id FROM pick_comments WHERE id = $1 AND accumulator_id = $2
         UNION ALL
         SELECT c.id FROM pick_comments c
         INNER JOIN subtree s ON c.parent_id = s.id
         WHERE c.accumulator_id = $2 AND c.deleted_at IS NULL
       )
       UPDATE pick_comments SET deleted_at = $3
       WHERE id IN (SELECT id FROM subtree) AND deleted_at IS NULL`,
      [commentId, accumulatorId, now],
    );
    return { success: true };
  }

  async recordView(accumulatorId: number): Promise<{ success: boolean }> {
    const listing = await this.marketplaceRepo.findOne({ where: { accumulatorId } });
    if (listing) {
      listing.viewCount = (listing.viewCount || 0) + 1;
      await this.marketplaceRepo.save(listing);
    }
    return { success: true };
  }

  private utcDayBounds(): { start: Date; end: Date } {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    return { start, end };
  }

  private async loadSellingPolicy(): Promise<{
    minimumROI: number;
    minimumWinRate: number;
    maxCouponsPerDay: number;
  }> {
    let minimumROI = 20.0;
    let minimumWinRate = 30.0;
    let maxCouponsPerDay = 0;
    try {
      const apiSettings = await this.apiSettingsRepo.findOne({ where: { id: 1 } });
      minimumROI = Number(apiSettings?.minimumROI ?? 20.0);
      minimumWinRate = Number(apiSettings?.minimumWinRate ?? 30.0);
      maxCouponsPerDay = Math.max(0, Math.floor(Number(apiSettings?.maxCouponsPerDay ?? 0)));
    } catch {
      this.logger.warn('Could not load api_settings for selling policy, using defaults');
    }
    return { minimumROI, minimumWinRate, maxCouponsPerDay };
  }

  private async countCouponsCreatedUtcToday(userId: number): Promise<number> {
    const { start, end } = this.utcDayBounds();
    return this.ticketRepo
      .createQueryBuilder('t')
      .where('t.userId = :userId', { userId })
      .andWhere('t.createdAt >= :start', { start })
      .andWhere('t.createdAt < :end', { end })
      .getCount();
  }

  /** Admins and AI tipster accounts are exempt (automated sync can create many coupons). */
  private async isExemptFromDailyCouponLimit(userId: number): Promise<boolean> {
    const user = await this.usersRepo.findOne({ where: { id: userId }, select: ['id', 'role'] });
    if (user?.role === 'admin') return true;
    const tip = await this.tipsterRepo.findOne({ where: { userId }, select: ['id', 'isAi'] });
    return !!tip?.isAi;
  }

  /** How many coupons this user may still create before end of current UTC day (for UI). */
  async getDailyCouponQuota(userId: number): Promise<{
    maxPerDay: number;
    usedToday: number;
    remaining: number | null;
    exempt: boolean;
    resetsAtUtc: string;
  }> {
    const policy = await this.loadSellingPolicy();
    const exempt = await this.isExemptFromDailyCouponLimit(userId);
    const usedToday = await this.countCouponsCreatedUtcToday(userId);
    const { end } = this.utcDayBounds();
    const resetsAtUtc = end.toISOString();
    if (exempt || policy.maxCouponsPerDay <= 0) {
      return {
        maxPerDay: policy.maxCouponsPerDay,
        usedToday,
        remaining: null,
        exempt,
        resetsAtUtc,
      };
    }
    const remaining = Math.max(0, policy.maxCouponsPerDay - usedToday);
    return {
      maxPerDay: policy.maxCouponsPerDay,
      usedToday,
      remaining,
      exempt: false,
      resetsAtUtc,
    };
  }
}
