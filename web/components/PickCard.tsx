'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { getAvatarUrl, shouldUnoptimizeGoogleAvatar } from '@/lib/site-config';
import { TeamBadge } from './TeamBadge';
import { useCurrency } from '@/context/CurrencyContext';
import { useLanguage, useT } from '@/context/LanguageContext';
import { formatDateTimeShort } from '@/lib/intl-locale';
import { useClientNow } from '@/hooks/useClientNow';
import { loginRedirectUrl } from '@/lib/login-redirect-path';
import { formatLiveFixturePeriod } from '@/lib/live-fixture-display';
import { tipsterRankBadgeClass, tipsterRankBadgeContent } from '@/lib/tipster-rank-ui';
import {
  displayPickHeading,
  displayPickTitle,
  formatFootballOutcomeLabel,
  LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING,
} from '@betrollover/shared-types';
import { KickoffUrgencyLine } from '@/components/KickoffUrgencyLine';
import { formatProfitUnits, formatRoiPercent } from '@/lib/tipster-profit';
import { FixtureLiveChip } from '@/components/FixtureLiveChip';
import { BookingCodeCopyBlock } from '@/components/BookingCodeCopyBlock';
import { BottomSheet } from '@/components/ios/BottomSheet';
import { PickSocialBar, type PickSocialCounts } from '@/components/pick-social/PickSocialBar';
import { Button, buttonClassName } from '@/components/ui/Button';
import { AiTipsterBadge } from '@/components/AiTipsterBadge';
import { accaDeskBoardBadge } from '@/lib/acca-desk-board-badge';
import { resultChipClass } from '@/lib/result-chip';
import { isAccaDeskTipsterType } from '@/lib/tipster-kind';
import { isFreeVipTipster } from '@/lib/free-vip';

interface Pick {
  id?: number;
  matchDescription?: string;
  prediction?: string;
  odds?: number;
  matchDate?: string | Date | null;
  homeScore?: number | null;
  awayScore?: number | null;
  fixtureStatus?: string | null;
  /** Live minute from API when fixture is in-play */
  fixtureStatusElapsed?: number | null;
  status?: string;
  /** Pick-level result (won/lost/void) - when set, match is finished */
  result?: string;
  homeTeamLogo?: string | null;
  awayTeamLogo?: string | null;
  homeCountryCode?: string | null;
  awayCountryCode?: string | null;
  homeTeamName?: string | null;
  awayTeamName?: string | null;
  leagueLabel?: string | null;
  redacted?: boolean;
  publicPreview?: boolean;
}

interface Tipster {
  id?: number;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  /** `acca_desk` vs classic `ai` — drives the Today/Tomorrow board chip, not an AI pill. */
  tipsterType?: string | null;
  tipster_type?: string | null;
  isAi?: boolean;
  is_ai?: boolean;
  winRate: number;
  roi?: number;
  totalPicks: number;
  wonPicks: number;
  lostPicks: number;
  /** Global all-time leaderboard rank; null if not on leaderboard (e.g. no settled picks). */
  rank: number | null;
}

/** Quiet, token-based sport labels — no emoji rainbow chips. */
const SPORT_META: Record<string, { label: string }> = {
  football: { label: 'Football' },
  basketball: { label: 'Basketball' },
  rugby: { label: 'Rugby' },
  mma: { label: 'MMA' },
  volleyball: { label: 'Volleyball' },
  hockey: { label: 'Hockey' },
  american_football: { label: 'Amer. Football' },
  tennis: { label: 'Tennis' },
  'multi-sport': { label: 'Multi-Sport' },
  multi: { label: 'Multi-Sport' },
};

/** One quiet style for every meta chip, so the brand colour stays reserved for the CTA. */
const META_CHIP =
  'inline-flex items-center px-2 py-0.5 rounded-[var(--radius-xs)] text-[11px] font-semibold bg-[var(--fill-secondary)] text-[var(--text)]';

/** Default states already implied by an upcoming kickoff. Showing them again reads as a second status. */
function restingPickStatus(value: string | null | undefined): boolean {
  const s = (value || '').trim().toLowerCase();
  return (
    s === '' ||
    s === 'pending' ||
    s === 'open' ||
    s === 'active' ||
    s === 'upcoming' ||
    s === 'ns' ||
    s === 'not_started' ||
    s === 'scheduled'
  );
}

/** Card rows are single-line; the bracketed explainer stays in the row title and the detail sheet. */
function compactOutcomeLabel(prediction: string | null | undefined): string {
  return formatFootballOutcomeLabel(prediction).replace(/\s*\([^)]*\)\s*$/, '');
}

/** Each side truncates on its own so a long home name never hides the away team. */
function MatchName({ pick }: { pick: Pick }) {
  const home = pick.homeTeamName?.trim();
  const away = pick.awayTeamName?.trim();
  if (!home || !away) {
    return <span className="min-w-0 truncate">{pick.matchDescription}</span>;
  }
  return (
    <span className="flex min-w-0 items-baseline gap-1">
      <span className="min-w-0 truncate">{home}</span>
      <span className="flex-shrink-0 text-[11px] font-medium text-[var(--text-muted)]">vs</span>
      <span className="min-w-0 truncate">{away}</span>
    </span>
  );
}

interface PickCardProps {
  id: number;
  title: string;
  totalPicks: number;
  totalOdds: number;
  price: number;
  sport?: string;
  status?: string;
  result?: string;
  picks: Pick[];
  purchaseCount?: number;
  reactionCount?: number;
  hasReacted?: boolean;
  commentCount?: number;
  /** Show like + comment row (marketplace, feeds). */
  socialEnabled?: boolean;
  /** List/detail APIs already included counts — avoids N+1 social-summary calls. */
  socialCountsFromServer?: boolean;
  onSocialCountsChange?: (counts: PickSocialCounts) => void;
  loginRedirectPath?: string;
  onView?: () => void;
  tipster?: Tipster | null;
  isPurchased?: boolean;
  canPurchase?: boolean;
  /** When true, shows View Details only (no purchase). Used for admin marketplace. */
  viewOnly?: boolean;
  /** When set with viewOnly, View Details links to this URL instead of opening modal. */
  detailsHref?: string;
  /** Collapse revealed legs to a few rows with expand (OddsJam-style stay-in-feed). */
  expandableLegs?: boolean;
  collapsedLegCount?: number;
  onPurchase: () => void;
  purchasing?: boolean;
  showUnveil?: boolean;
  onUnveilClose?: () => void;
  className?: string;
  createdAt?: string;
  /** Buyer review summary for this pick */
  avgRating?: number | null;
  reviewCount?: number | null;
  /** From API: viewer may see full legs (purchase, subscription, free/settled, seller, admin). Drives View vs Purchase CTA when true. */
  picksRevealed?: boolean;
  /** Price 0 but legs stay covered until an active AccaSure1X2 VIP subscription. */
  requiresSubscription?: boolean;
  /** House VIP desk slip unlocked for everyone (Free VIP). Falls back to tipster username/type. */
  isFreeVip?: boolean;
  /** When legs are visible, API may include bookmaker + code (withheld for locked paid picks). */
  bookmakerKey?: string | null;
  bookingCode?: string | null;
  /** Logged-in users who copied booking code (deduped); from API when code is visible */
  bookingCodeCopyCount?: number;
}

export function PickCard({
  id,
  title,
  totalPicks,
  totalOdds,
  price,
  sport,
  status,
  result,
  picks,
  purchaseCount,
  tipster,
  isPurchased = false,
  canPurchase = true,
  viewOnly = false,
  detailsHref,
  expandableLegs = false,
  collapsedLegCount = 2,
  onPurchase,
  purchasing = false,
  showUnveil = false,
  onUnveilClose,
  reactionCount = 0,
  hasReacted = false,
  commentCount = 0,
  socialEnabled = true,
  socialCountsFromServer = false,
  onSocialCountsChange,
  loginRedirectPath: loginRedirectPathProp,
  onView,
  className = '',
  createdAt,
  avgRating,
  reviewCount,
  picksRevealed = false,
  requiresSubscription = false,
  isFreeVip,
  bookmakerKey,
  bookingCode,
  bookingCodeCopyCount = 0,
}: PickCardProps) {
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [showUnveilModal, setShowUnveilModal] = useState(false);
  const [legsExpanded, setLegsExpanded] = useState(false);
  const [showPurchaseConfirm, setShowPurchaseConfirm] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const t = useT();
  const { lang } = useLanguage();
  const clientNow = useClientNow(30_000);
  const { format, formatGhs } = useCurrency();
  const loginRedirectPath = loginRedirectPathProp ?? loginRedirectUrl('/marketplace');

  /** Price display: primary in selected currency, secondary shows GHS if different */
  const priceDisplay = price > 0 ? format(price, { showOriginal: true }) : null;
  const priceLabel = priceDisplay?.primary ?? formatGhs(price);
  /** Payment CTAs always state the real charge (GHS), not the reference conversion. */
  const chargeLabel = formatGhs(price);

  // Update unveil modal when prop changes
  useEffect(() => {
    if (showUnveil) {
      setShowUnveilModal(true);
    }
  }, [showUnveil]);

  const isFree = price === 0 && !requiresSubscription;
  /** Trust server reveal; free marketplace picks may omit picksRevealed when legs are already public. */
  const hasPublicLegPreview = picks.some(
    (p) =>
      !!(p.homeTeamName || p.awayTeamName || (p.matchDescription && /vs/i.test(p.matchDescription))),
  );
  const showFullDetails = isPurchased || picksRevealed || (isFree && hasPublicLegPreview && !requiresSubscription);
  /** Same reveal gate as legs — View CTA when the buyer already has access. */
  const showAccessCTA = showFullDetails;
  const showLockedPreview = !showFullDetails && hasPublicLegPreview;
  const subscribeHref = tipster?.username
    ? `/tipsters/${encodeURIComponent(tipster.username)}#subscription-packages`
    : '/subscriptions/marketplace';

  const purchaseActivityLabel =
    purchaseCount !== undefined && purchaseCount > 0
      ? isFree
        ? purchaseCount === 1
          ? t('pick_card.badge_free_unlocks_one')
          : t('pick_card.badge_free_unlocks_other', { n: String(purchaseCount) })
        : purchaseCount === 1
          ? t('pick_card.badge_purchases_one')
          : t('pick_card.badge_purchases_other', { n: String(purchaseCount) })
      : null;

  const displayStatus = result && ['won', 'lost', 'void'].includes(result) ? result : status;
  const statusColor = displayStatus ? resultChipClass(displayStatus) : '';
  const deskBoard = accaDeskBoardBadge(title, tipster?.tipsterType ?? tipster?.tipster_type, picks);
  const titleLegs = picks.map((p) => ({
    homeTeam: p.homeTeamName,
    awayTeam: p.awayTeamName,
    matchDescription: p.matchDescription,
    prediction: p.prediction,
    matchDate: p.matchDate,
  }));
  const displayTitle = displayPickTitle(title, titleLegs, t('seo.pick_fallback_title'));
  const headingTitle = displayPickHeading(title, titleLegs, t('seo.pick_fallback_title'));

  const tipsterType = tipster?.tipsterType ?? tipster?.tipster_type;
  const showFreeVip =
    !requiresSubscription && (isFreeVip ?? isFreeVipTipster(tipster?.username, tipsterType));
  const isAutomatedTipster = !!(
    tipster?.isAi ||
    tipster?.is_ai ||
    isAccaDeskTipsterType(tipsterType)
  );

  const settledCount = tipster ? tipster.wonPicks + tipster.lostPicks : 0;
  const earlySample = settledCount > 0 && settledCount < LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING;
  const roiValue = Number(tipster?.roi ?? 0);
  const roiTone =
    settledCount === 0 || Math.abs(roiValue) < 1
      ? 'text-[var(--text)]'
      : roiValue > 0
        ? 'text-[var(--success)]'
        : 'text-[var(--destructive)]';

  const picksN = tipster?.totalPicks ?? totalPicks;
  const picksCountLabel =
    picksN === 1 ? t('pick_card.picks_abbrev_one') : t('pick_card.picks_abbrev', { n: String(picksN) });

  const legsOnCard = (showFullDetails || showLockedPreview) && picks.length > 0;
  /** Settled legs already carry their own won/lost chips; repeating the slip result adds noise. */
  const showCouponStatus =
    !!displayStatus &&
    !restingPickStatus(displayStatus) &&
    !(showFullDetails && ['won', 'lost', 'void'].includes(displayStatus));
  const sportKey = sport?.toLowerCase() || '';
  /** Football is the marketplace default — keep the chip for other sports only. */
  const showSportChip = Boolean(sportKey && sportKey !== 'football' && SPORT_META[sportKey]);
  const showMetaChips = Boolean(
    purchaseActivityLabel || showSportChip || showCouponStatus || requiresSubscription || showFreeVip,
  );

  const handlePurchase = () => {
    if (price > 0) {
      setShowPurchaseConfirm(true);
      return;
    }
    onPurchase();
  };

  const confirmPurchase = () => {
    setShowPurchaseConfirm(false);
    setShowDetailsModal(false);
    onPurchase();
  };

  const handleViewDetails = () => {
    onView?.();
    if (isPurchased) {
      setShowUnveilModal(true);
    } else {
      setShowDetailsModal(true);
    }
  };

  return (
    <>
      <article
        className={`pick-card-palette group relative flex flex-col overflow-hidden rounded-[1.25rem] border border-[var(--separator)] bg-[var(--card)] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-18px_rgba(15,23,42,0.22)] transition-[box-shadow,border-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:border-[var(--primary)]/30 hover:shadow-[0_2px_4px_rgba(15,23,42,0.05),0_18px_36px_-18px_rgba(15,23,42,0.3)] ${className}`}
      >
        <div className="flex flex-1 flex-col gap-3.5 p-4 sm:p-5">
          {(tipster || title) && (
            <header className="flex items-center gap-3 min-w-0">
              {tipster?.avatarUrl && !avatarError ? (
                <div className="relative h-10 w-10 flex-shrink-0 overflow-hidden rounded-full bg-[var(--fill-secondary)] ring-1 ring-[var(--separator)]">
                  <Image
                    src={getAvatarUrl(tipster.avatarUrl, 40)!}
                    alt={tipster.displayName}
                    width={40}
                    height={40}
                    className="h-full w-full object-cover"
                    unoptimized={shouldUnoptimizeGoogleAvatar(getAvatarUrl(tipster.avatarUrl, 40))}
                    onError={() => setAvatarError(true)}
                  />
                </div>
              ) : (
                <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold ${tipster ? tipsterRankBadgeClass(tipster.rank) : 'bg-[var(--fill-secondary)] text-[var(--text-muted)]'}`}>
                  {tipster ? tipsterRankBadgeContent(tipster.rank) : '?'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p
                  className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]"
                  title={tipster ? `${t('pick_card.tipster')}: ${tipster.displayName}` : t('pick_card.tipster')}
                >
                  {tipster?.displayName || t('pick_card.tipster')}
                </p>
                <div className="mt-1 flex items-center gap-x-1.5 min-w-0 overflow-hidden whitespace-nowrap text-[12px] text-[var(--text-muted)] tabular-nums">
                  {isAutomatedTipster ? <AiTipsterBadge className="shrink-0" tone="neutral" tipsterType={tipsterType} /> : null}
                  <span>{picksCountLabel}</span>
                  {earlySample ? (
                    <>
                      <span aria-hidden>·</span>
                      <span
                        title={t('tipster.early_sample_hint', {
                          n: String(LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING),
                        })}
                      >
                        {t('tipster.early_sample')}
                      </span>
                    </>
                  ) : null}
                  {avgRating != null && avgRating > 0 ? (
                    <>
                      <span aria-hidden>·</span>
                      <span className="font-semibold text-[var(--accent)]">
                        <span aria-hidden>★ </span>
                        {Number(avgRating).toFixed(1)}
                        {reviewCount != null && reviewCount > 0 ? (
                          <span className="font-normal text-[var(--text-muted)]"> ({reviewCount})</span>
                        ) : null}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
              {deskBoard ? (
                <span
                  className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-[var(--radius-xs)] border border-[var(--separator)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text)]"
                  title={
                    deskBoard === 'tomorrow'
                      ? t('pick_card.desk_tomorrow_title')
                      : t('pick_card.desk_today_title')
                  }
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--primary)]" aria-hidden />
                  {deskBoard === 'tomorrow' ? t('pick_card.desk_tomorrow') : t('pick_card.desk_today')}
                </span>
              ) : null}
            </header>
          )}

          {tipster ? (
            <dl className="grid grid-cols-3 divide-x divide-[var(--separator)] rounded-xl bg-[var(--fill-secondary)]/70 py-2">
              <div className="min-w-0 px-2 text-center">
                <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  {t('tipster.win_rate_short')}
                </dt>
                <dd className="mt-0.5 text-[15px] font-bold tabular-nums text-[var(--text)]">
                  {settledCount > 0 && tipster.winRate != null ? `${Number(tipster.winRate).toFixed(1)}%` : '—'}
                </dd>
              </div>
              <div className="min-w-0 px-2 text-center" title={t('tipster.roi_hint')}>
                <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  {t('tipster.roi')}
                </dt>
                <dd className={`mt-0.5 text-[15px] font-bold tabular-nums ${roiTone}`}>
                  {settledCount > 0 && tipster.roi != null ? formatRoiPercent(tipster.roi) : '—'}
                </dd>
              </div>
              <div
                className="min-w-0 px-2 text-center"
                title={t('tipster.profit_hint', { n: String(settledCount) })}
              >
                <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  {t('tipster.profit_label')}
                </dt>
                <dd className={`mt-0.5 truncate text-[15px] font-bold tabular-nums ${roiTone}`}>
                  {settledCount > 0 && tipster.roi != null ? (
                    <>
                      {formatProfitUnits(tipster.roi, settledCount)}
                      <span className="ml-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                        {t('tipster.units_short')}
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
            </dl>
          ) : null}

          {/* Team names live on the leg rows when they are on the card; the heading stays for SEO. */}
          <div className="flex items-end justify-between gap-4 min-w-0">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)] tabular-nums">
                {totalPicks === 1
                  ? t('pick_card.selections_one')
                  : t('pick_card.selections_other', { n: String(totalPicks) })}
              </p>
              {legsOnCard ? (
                displayTitle ? <h3 className="sr-only">{displayTitle}</h3> : null
              ) : headingTitle ? (
                <h3
                  className="mt-0.5 line-clamp-2 text-[15px] font-semibold leading-snug text-[var(--text)]"
                  title={headingTitle}
                >
                  {headingTitle}
                </h3>
              ) : null}
              <KickoffUrgencyLine picks={picks} className="mt-1" />
              {createdAt ? (
                <span className="sr-only">
                  {t('pick_card.created')} {formatDateTimeShort(createdAt, lang)}
                </span>
              ) : null}
            </div>
            <div className="flex-shrink-0 text-right">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                {t('pick_card.combined_odds_label')}
              </p>
              <p className="mt-0.5 font-display text-[1.25rem] font-bold leading-none tracking-tight tabular-nums text-[var(--text)]">
                {Number(totalOdds).toFixed(2)}
              </p>
            </div>
          </div>

          {showMetaChips || (price > 0 && priceDisplay) ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {showMetaChips ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {showFreeVip ? (
                <span
                  className={META_CHIP}
                  title={t('free_vip.badge_hint')}
                >
                  {t('free_vip.badge')}
                </span>
              ) : null}
              {purchaseActivityLabel && (
                <span
                  className={META_CHIP}
                  title={isFree ? t('pick_card.badge_free_unlocks_hint') : t('pick_card.badge_purchases_hint')}
                >
                  {purchaseActivityLabel}
                </span>
              )}
              {showSportChip ? (
                <span className={META_CHIP}>{SPORT_META[sportKey].label}</span>
              ) : null}
              {showCouponStatus && displayStatus ? (
                <span className={`inline-flex px-2 py-0.5 rounded-[var(--radius-xs)] text-[11px] font-medium ${statusColor}`}>
                  {t(`status.${displayStatus}` as any) || displayStatus.replace(/_/g, ' ')}
                </span>
              ) : null}
              {requiresSubscription ? (
                <span className={META_CHIP}>
                  {t('pick_card.vip_included')}
                </span>
              ) : null}
            </div>
            ) : <span aria-hidden />}
            {price > 0 && priceDisplay && (
              <p className="ml-auto text-right">
                <span className="text-[17px] font-bold tracking-tight tabular-nums text-[var(--text)]">
                  {priceDisplay.primary}
                </span>
                {priceDisplay.original && (
                  <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">({priceDisplay.original})</span>
                )}
              </p>
            )}
          </div>
          ) : null}

          {showFullDetails && bookmakerKey && bookingCode ? (
            <BookingCodeCopyBlock
              couponId={id}
              bookmakerKey={bookmakerKey}
              bookingCode={bookingCode}
              initialCopyCount={bookingCodeCopyCount}
              dense
            />
          ) : null}

          {/* Pick Details - Show for free or purchased picks */}
          {showFullDetails && picks.length > 0 && (
            <div className="flex-1">
              <ul className="divide-y divide-[var(--separator)] overflow-hidden rounded-xl border border-[var(--separator)]">
                {(expandableLegs && !legsExpanded ? picks.slice(0, collapsedLegCount) : picks.slice(0, expandableLegs ? picks.length : 3)).map((p, i) => {
                  const matchDate = p.matchDate ? new Date(p.matchDate) : null;
                  const pickSettled = ['won', 'lost'].includes(p.result || '');
                  const isStarted =
                    matchDate && clientNow != null ? matchDate.getTime() <= clientNow : false;
                  const hasLiveScore = p.homeScore != null && p.awayScore != null;
                  const isLive =
                    !pickSettled &&
                    ['1H', '2H', 'HT', 'ET', 'P', 'BT', 'LIVE'].includes(p.fixtureStatus || '');
                  const isFinished = pickSettled || ['FT', 'AET', 'PEN'].includes(p.fixtureStatus || '');
                  const legResult = p.result || p.status;
                  const showLegResult = !!legResult && !restingPickStatus(legResult);
                  return (
                    <li key={i} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p
                          className="flex items-center gap-1.5 min-w-0 text-[13px] font-semibold leading-snug text-[var(--text)]"
                          title={p.matchDescription}
                        >
                          {(p.homeTeamLogo || p.awayTeamLogo || p.homeCountryCode || p.awayCountryCode) && (
                            <span className="flex flex-shrink-0 items-center gap-0.5">
                              <TeamBadge logo={p.homeTeamLogo} countryCode={p.homeCountryCode} name={p.homeTeamName || undefined} size={16} />
                              <TeamBadge logo={p.awayTeamLogo} countryCode={p.awayCountryCode} name={p.awayTeamName || undefined} size={16} />
                            </span>
                          )}
                          <MatchName pick={p} />
                        </p>
                        <p
                          className="mt-1 flex items-baseline gap-1.5 min-w-0 whitespace-nowrap text-[12px] leading-snug"
                          title={formatFootballOutcomeLabel(p.prediction)}
                        >
                          <span className="flex-shrink-0 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                            {t('pick_card.leg_tip_label')}
                          </span>
                          <span className="min-w-0 truncate font-medium text-[var(--text)]">
                            {compactOutcomeLabel(p.prediction)}
                          </span>
                        </p>
                        {(matchDate || hasLiveScore) && (
                          <div className="mt-1 flex items-center gap-1.5 min-w-0 overflow-hidden whitespace-nowrap text-[11px] tabular-nums">
                          {isFinished ? (
                            <>
                              <span className="flex-shrink-0 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                                {t('pick_card.leg_result_label')}
                              </span>
                              <span className="flex-shrink-0 font-semibold text-[var(--text)]">
                                {hasLiveScore ? `FT ${p.homeScore}-${p.awayScore}` : 'FT'}
                              </span>
                            </>
                          ) : isLive ? (
                            <FixtureLiveChip
                              label={
                                hasLiveScore
                                  ? `${formatLiveFixturePeriod(p.fixtureStatus, p.fixtureStatusElapsed)} ${p.homeScore}-${p.awayScore}`
                                  : formatLiveFixturePeriod(p.fixtureStatus, p.fixtureStatusElapsed)
                              }
                              className="flex-shrink-0 text-[11px] px-1.5 py-px"
                            />
                          ) : isStarted ? (
                            <span className="flex-shrink-0 font-medium text-[var(--primary)]">
                              {t('kickoff.started_short')}
                            </span>
                          ) : null}
                          {matchDate ? (
                            <>
                              {isFinished || isLive || isStarted ? (
                                <span className="flex-shrink-0 text-[var(--text-muted)]" aria-hidden>·</span>
                              ) : null}
                              <span className="min-w-0 truncate text-[var(--text-muted)]">
                                {formatDateTimeShort(matchDate, lang)}
                              </span>
                            </>
                          ) : null}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-shrink-0 flex-col items-end gap-1">
                        <span className="rounded-sm bg-[var(--fill-secondary)] px-2 py-1 text-[13px] font-bold leading-none tabular-nums text-[var(--text)]">
                          {Number(p.odds || 0).toFixed(2)}
                        </span>
                        {showLegResult ? (
                          <span className={`rounded-[var(--radius-xs)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${resultChipClass(legResult)}`}>
                            {legResult}
                          </span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
                {expandableLegs && picks.length > collapsedLegCount ? (
                  <li className="px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() => setLegsExpanded((v) => !v)}
                      className="touch-target text-xs font-semibold text-[var(--primary)] hover:underline py-0.5"
                    >
                      {legsExpanded
                        ? t('pick_card.collapse_legs')
                        : t('pick_card.expand_legs', { n: String(picks.length - collapsedLegCount) })}
                    </button>
                  </li>
                ) : !expandableLegs && picks.length > 3 ? (
                  <li className="px-3 py-2 text-xs text-[var(--text-muted)]">
                    {t('pick_card.more_picks', { n: String(picks.length - 3) })}
                  </li>
                ) : null}
              </ul>
            </div>
          )}

          {/* Public preview for gated paid picks — teams / kickoff / market / odds stay visible */}
          {showLockedPreview && (
            <div className="flex-1">
              <ul className="divide-y divide-[var(--separator)] overflow-hidden rounded-xl border border-[var(--separator)]">
                {picks.slice(0, 3).map((p, i) => (
                  <li key={i} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p
                        className="flex items-center gap-1.5 min-w-0 text-[13px] font-semibold leading-snug text-[var(--text)]"
                        title={p.matchDescription}
                      >
                        {(p.homeTeamLogo || p.awayTeamLogo || p.homeCountryCode || p.awayCountryCode) && (
                          <span className="flex flex-shrink-0 items-center gap-0.5">
                            <TeamBadge logo={p.homeTeamLogo} countryCode={p.homeCountryCode} name={p.homeTeamName || undefined} size={16} />
                            <TeamBadge logo={p.awayTeamLogo} countryCode={p.awayCountryCode} name={p.awayTeamName || undefined} size={16} />
                          </span>
                        )}
                        <MatchName pick={p} />
                      </p>
                      <p
                        className="mt-1 flex items-baseline gap-1.5 min-w-0 whitespace-nowrap text-[12px] leading-snug"
                        title={formatFootballOutcomeLabel(p.prediction)}
                      >
                        <span className="flex-shrink-0 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                          {t('pick_card.leg_tip_label')}
                        </span>
                        <span className="min-w-0 truncate font-medium text-[var(--text)]">
                          {compactOutcomeLabel(p.prediction)}
                        </span>
                      </p>
                      {p.leagueLabel || p.matchDate ? (
                        <p className="mt-1 flex items-center gap-1.5 min-w-0 whitespace-nowrap text-[11px] text-[var(--text-muted)] tabular-nums">
                          {p.matchDate ? <span className="flex-shrink-0">{formatDateTimeShort(p.matchDate, lang)}</span> : null}
                          {p.leagueLabel && p.matchDate ? <span className="flex-shrink-0" aria-hidden>·</span> : null}
                          {p.leagueLabel ? <span className="min-w-0 truncate">{p.leagueLabel}</span> : null}
                        </p>
                      ) : null}
                    </div>
                    {p.odds != null ? (
                      <span className="flex-shrink-0 rounded-sm bg-[var(--fill-secondary)] px-2 py-1 text-[13px] font-bold leading-none tabular-nums text-[var(--text)]">
                        {Number(p.odds || 0).toFixed(2)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] text-[var(--text-muted)] text-center pick-reasoning-gate">
                {requiresSubscription
                  ? t('pick_card.subscribe_to_view')
                  : viewOnly || isFree
                    ? t('pick_card.sign_in_to_view')
                    : t('pick_card.purchase_to_view')}
              </p>
            </div>
          )}

          {/* Locked Message when no public leg preview is available */}
          {!showFullDetails && !showLockedPreview && (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-[var(--separator)] bg-[var(--fill-secondary)]/60 px-3 py-4">
              <div className="text-center">
                <svg
                  className="mx-auto mb-0.5 h-4 w-4 text-[var(--text-muted)]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <rect x="5" y="11" width="14" height="10" rx="2" />
                  <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                </svg>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {requiresSubscription
                    ? t('pick_card.subscribe_to_view')
                    : viewOnly || isFree
                      ? t('pick_card.sign_in_to_view')
                      : t('pick_card.purchase_to_view')}
                </p>
              </div>
            </div>
          )}

          <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[var(--separator)] pt-3">
            {socialEnabled && (
              <div className="flex-shrink-0">
                <PickSocialBar
                  pickId={id}
                  reactionCount={reactionCount}
                  hasReacted={hasReacted}
                  commentCount={commentCount}
                  socialCountsFromServer={socialCountsFromServer}
                  enabled
                  loginRedirectPath={loginRedirectPath}
                  onCountsChange={onSocialCountsChange}
                />
              </div>
            )}
            <div className="min-w-[9rem] flex-1">
            {showAccessCTA ? (
              <Link
                href={detailsHref ?? `/coupons/${id}`}
                className={buttonClassName({ variant: 'primary', size: 'sm', fullWidth: true, className: 'text-[13px] font-semibold' })}
              >
                {t('pick_card.view_details')}
              </Link>
            ) : requiresSubscription ? (
              <Link
                href={subscribeHref}
                className={buttonClassName({ variant: 'accent', size: 'sm', fullWidth: true, className: 'text-[13px] font-semibold' })}
              >
                {t('pick_card.subscribe_cta')}
              </Link>
            ) : viewOnly || isFree ? (
              <Link
                href={loginRedirectPath}
                className={buttonClassName({ variant: 'accent', size: 'sm', fullWidth: true, className: 'text-[13px] font-semibold' })}
              >
                {t('pick_card.sign_in_cta')}
              </Link>
            ) : canPurchase ? (
              <Button
                type="button"
                variant="accent"
                size="sm"
                fullWidth
                onClick={handlePurchase}
                disabled={purchasing}
                className="text-[13px] font-semibold"
              >
                {purchasing ? t('pick_card.processing') : t('pick_card.purchase')}
              </Button>
            ) : (
              <Link
                href="/wallet"
                className={buttonClassName({ variant: 'accent', size: 'sm', fullWidth: true, className: 'text-[13px] font-semibold' })}
              >
                {t('pick_card.top_up_wallet')}
              </Link>
            )}
            </div>
          </div>
        </div>
      </article>

      <BottomSheet
        open={showPurchaseConfirm}
        onClose={() => setShowPurchaseConfirm(false)}
        title={t('pick_card.confirm_purchase_title')}
        doneLabel={t('common.cancel')}
        maxHeightClass="max-h-[min(70dvh,480px)]"
      >
        <div className="p-4 sm:p-5 space-y-4">
          <p className="text-sm text-[var(--text)] leading-relaxed">{t('pick_card.confirm_purchase_body')}</p>
          <div className="rounded-xl border border-[var(--primary)]/25 bg-[var(--primary-light)] px-4 py-3">
            <p className="text-xs font-bold text-[var(--primary)] mb-1">
              {t('pick_detail.escrow_badge_title')}
            </p>
            <p className="text-xs text-[var(--text)] leading-relaxed">
              {t('pick_card.funds_escrow_note')}
            </p>
            {priceDisplay?.original ? (
              <p className="text-[11px] text-[var(--text-muted)] mt-1.5 tabular-nums">
                {priceDisplay.primary} · {priceDisplay.original}
              </p>
            ) : (
              <p className="text-[11px] text-[var(--text-muted)] mt-1.5 tabular-nums">
                {priceLabel}
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="primary"
            fullWidth
            onClick={confirmPurchase}
            disabled={purchasing}
            className="touch-target min-h-[48px] rounded-xl"
          >
            {purchasing
              ? t('pick_card.processing')
              : t('pick_card.confirm_purchase_cta', {
                  price: chargeLabel,
                })}
          </Button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={showDetailsModal}
        onClose={() => setShowDetailsModal(false)}
        title={t('pick_card.pick_details')}
        maxHeightClass="max-h-[min(92dvh,800px)]"
      >
            <div className="p-4 sm:p-6">
              {/* Tipster Info */}
              {tipster && (
                <div className="mb-6 pb-6 border-b border-[var(--separator)]">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center text-sm font-bold ${tipsterRankBadgeClass(tipster.rank)}`}>
                      {tipsterRankBadgeContent(tipster.rank)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium text-base text-[var(--text)]">{tipster.displayName}</p>
                        {deskBoard ? (
                          <span
                            className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[var(--primary)] text-white"
                          >
                            {deskBoard === 'tomorrow' ? t('pick_card.desk_tomorrow') : t('pick_card.desk_today')}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 min-w-0">
                        <span className="text-sm text-[var(--text-muted)]">
                          {t('pick_card.picks_count', { n: String(tipster.totalPicks) })}
                        </span>
                        <span className="text-sm font-medium text-[var(--success)]">
                          {t('pick_card.win_rate', { rate: (tipster?.winRate != null ? Number(tipster.winRate).toFixed(2) : '—') })}
                        </span>
                        <span className="text-sm text-[var(--text-muted)]">
                          {tipster.wonPicks}W / {tipster.lostPicks}L
                        </span>
                        {tipster.wonPicks + tipster.lostPicks > 0 &&
                          tipster.wonPicks + tipster.lostPicks < LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING && (
                          <span
                            className="text-sm font-semibold text-[var(--text-muted)]"
                            title={t('tipster.early_sample_hint', {
                              n: String(LEADERBOARD_MIN_SETTLED_FOR_PRIMARY_RANKING),
                            })}
                          >
                            {t('tipster.early_sample')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Coupon Info */}
              <div className="mb-6">
                {title ? (
                  <h2 className="text-base font-semibold text-[var(--text)] mb-2">{title}</h2>
                ) : null}
                <div className="flex items-center gap-4 mb-4">
                  <span className="text-sm text-[var(--text-muted)]">
                    {t('pick_card.picks_odds', { n: String(totalPicks), odds: Number(totalOdds).toFixed(2) })}
                  </span>
                  <span className={`text-lg font-bold ${price === 0 ? 'text-[var(--success)]' : 'text-[var(--primary)]'}`}>
                    {requiresSubscription
                      ? t('pick_card.vip_included')
                      : price === 0
                        ? t('status.free')
                        : priceLabel}
                  </span>
                </div>
                {bookmakerKey && bookingCode ? (
                  <BookingCodeCopyBlock
                    couponId={id}
                    bookmakerKey={bookmakerKey}
                    bookingCode={bookingCode}
                    initialCopyCount={bookingCodeCopyCount}
                  />
                ) : null}
              </div>

              {/* All Picks */}
              <div>
                <h4 className="font-semibold text-[var(--text)] mb-3">{t('pick_card.all_selections')}</h4>
                <ul className="space-y-3">
                  {picks.map((p, i) => {
                    const hasScore = p.homeScore != null && p.awayScore != null;
                    const pickResult = p.result || p.status;
                    return (
                      <li key={i} className="flex justify-between items-start gap-2 min-w-0 p-3 bg-[var(--fill-secondary)] rounded-lg">
                        <div className="flex-1 pr-2 sm:pr-4 min-w-0">
                          <span className="text-[var(--text)] font-medium flex items-center gap-2 min-w-0">
                            {(p.homeTeamLogo || p.awayTeamLogo || p.homeCountryCode || p.awayCountryCode) && (
                              <span className="flex items-center gap-1 flex-shrink-0">
                                <TeamBadge logo={p.homeTeamLogo} countryCode={p.homeCountryCode} name={p.homeTeamName || undefined} size={20} />
                                <TeamBadge logo={p.awayTeamLogo} countryCode={p.awayCountryCode} name={p.awayTeamName || undefined} size={20} />
                              </span>
                            )}
                            <span className="min-w-0 break-words leading-snug">{p.matchDescription}</span>
                          </span>
                          {(hasScore || pickResult) && (
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                              {hasScore && (
                                <span className="text-sm font-bold text-[var(--primary)]">
                                  {p.homeScore} - {p.awayScore}
                                </span>
                              )}
                              {pickResult && (
                                <span className={`text-[11px] font-bold uppercase px-1.5 py-0.5 rounded ${resultChipClass(pickResult)}`}>
                                  {t(`status.${pickResult}`) || pickResult}
                                </span>
                              )}
                              {p.fixtureStatus && (
                                <span className="text-[11px] text-[var(--text-muted)] bg-[var(--border)]/30 px-1.5 py-0.5 rounded">
                                  {p.fixtureStatus}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0 min-w-0">
                          <span className="text-sm text-[var(--text-muted)] block truncate max-w-[8rem] sm:max-w-none">{formatFootballOutcomeLabel(p.prediction)}</span>
                          <span className="text-sm font-semibold text-[var(--primary)] tabular-nums">@{Number(p.odds || 0).toFixed(2)}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Purchase Button in Modal - only when legs are not already visible to this viewer */}
              {!isPurchased && !picksRevealed && (
                <div className="mt-6 pt-6 border-t border-[var(--separator)]">
                  {requiresSubscription ? (
                    <Link
                      href={subscribeHref}
                      className={buttonClassName({ variant: 'accent', fullWidth: true, className: 'px-6 py-3' })}
                    >
                      {t('pick_card.subscribe_cta')}
                    </Link>
                  ) : canPurchase ? (
                    <Button
                      type="button"
                      variant="primary"
                      fullWidth
                      onClick={() => {
                        setShowDetailsModal(false);
                        handlePurchase();
                      }}
                      disabled={purchasing}
                      className="px-6 py-3"
                    >
                      {purchasing ? t('pick_card.processing') : t('pick_card.purchase_for', { price: chargeLabel })}
                    </Button>
                  ) : (
                    <Link
                      href="/wallet"
                      className={buttonClassName({ variant: 'accent', fullWidth: true, className: 'px-6 py-3' })}
                    >
                      {t('pick_card.top_up_wallet_to_purchase')}
                    </Link>
                  )}
                </div>
              )}
            </div>
      </BottomSheet>

      <BottomSheet
        open={showUnveilModal || showUnveil}
        onClose={() => {
          setShowUnveilModal(false);
          if (onUnveilClose) onUnveilClose();
        }}
        title={t('pick_card.pick_unlocked')}
        maxHeightClass="max-h-[min(92dvh,800px)]"
      >
            <div className="p-4 sm:p-6">
              {/* Success Message */}
              <div className="text-center mb-6">
                <p className="text-base text-[var(--text)] mb-2">
                  {t('pick_card.pick_unlocked_msg')}
                </p>
                {price > 0 ? (
                  <p className="text-sm text-[var(--text-muted)]">
                    {t('pick_card.funds_escrow_note')}
                  </p>
                ) : null}
              </div>

              {/* Coupon Details */}
              <div className="ios-grouped-section p-4 sm:p-5 mb-6">
                {tipster && (
                  <div className="mb-4 pb-4 border-b border-[var(--separator)]">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold ${tipsterRankBadgeClass(tipster.rank)}`}>
                        {tipsterRankBadgeContent(tipster.rank)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-[var(--text)]">{tipster.displayName}</p>
                          {deskBoard ? (
                            <span
                              className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[var(--primary)] text-white"
                            >
                              {deskBoard === 'tomorrow' ? t('pick_card.desk_tomorrow') : t('pick_card.desk_today')}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-[var(--text-muted)]">
                          {t('pick_card.win_rate', { rate: (tipster?.winRate != null ? Number(tipster.winRate).toFixed(2) : '—') })} • {t('pick_card.picks_count', { n: String(tipster.totalPicks) })}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {title ? (
                  <h2 className="text-base font-semibold text-[var(--text)] mb-3">{title}</h2>
                ) : null}
                <div className="flex items-center gap-4 mb-4">
                  <span className="text-sm text-[var(--text-muted)]">
                    {t('pick_card.picks_odds', { n: String(totalPicks), odds: Number(totalOdds).toFixed(2) })}
                  </span>
                  <span className={`text-lg font-bold ${price === 0 ? 'text-[var(--success)]' : 'text-[var(--primary)]'}`}>
                    {requiresSubscription
                      ? t('pick_card.vip_included')
                      : price === 0
                        ? t('status.free')
                        : priceLabel}
                  </span>
                </div>

                <div>
                  <h4 className="font-semibold text-[var(--text)] mb-3">{t('pick_card.all_selections')}</h4>
                  <ul className="space-y-2">
                    {picks.map((p, i) => {
                      const hasScore = p.homeScore != null && p.awayScore != null;
                      const pickResult = p.result || p.status;
                      return (
                        <li key={i} className="flex justify-between items-start gap-2 min-w-0 p-2 bg-[var(--fill-secondary)] rounded-lg">
                          <div className="flex-1 pr-2 sm:pr-4 min-w-0">
                            <span className="text-sm text-[var(--text)] font-medium flex items-center gap-2 min-w-0">
                              {(p.homeTeamLogo || p.awayTeamLogo || p.homeCountryCode || p.awayCountryCode) && (
                                <span className="flex items-center gap-1 flex-shrink-0">
                                  <TeamBadge logo={p.homeTeamLogo} countryCode={p.homeCountryCode} name={p.homeTeamName || undefined} size={18} />
                                  <TeamBadge logo={p.awayTeamLogo} countryCode={p.awayCountryCode} name={p.awayTeamName || undefined} size={18} />
                                </span>
                              )}
                              <span className="min-w-0 break-words leading-snug">{p.matchDescription}</span>
                            </span>
                            {(hasScore || pickResult) && (
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                {hasScore && (
                                  <span className="text-xs font-bold text-[var(--primary)]">
                                    {p.homeScore} - {p.awayScore}
                                  </span>
                                )}
{pickResult && (
                                <span className={`text-[11px] font-bold uppercase px-1.5 py-0.5 rounded ${resultChipClass(pickResult)}`}>
                                  {t(`status.${pickResult}`) || pickResult}
                                </span>
                              )}
                                {p.fixtureStatus && (
                                  <span className="text-[11px] text-[var(--text-muted)] bg-[var(--border)]/30 px-1.5 py-0.5 rounded">
                                    {p.fixtureStatus}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="text-right flex-shrink-0 min-w-0">
                            <span className="text-xs text-[var(--text-muted)] block truncate max-w-[7rem] sm:max-w-none">{formatFootballOutcomeLabel(p.prediction)}</span>
                            <span className="text-xs font-semibold text-[var(--primary)] tabular-nums">@{Number(p.odds || 0).toFixed(2)}</span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>

              {price > 0 && (
                <div className="bg-[var(--fill-secondary)] border border-[var(--separator)] rounded-xl p-4 mb-6">
                  <div className="flex items-start gap-3">
                    <span className="text-sm font-semibold text-[var(--primary)]">{t('pick.escrow')}</span>
                    <div>
                      <p className="font-semibold text-[var(--text)] mb-1">{t('pick_card.funds_in_escrow')}</p>
                      <p className="text-sm text-[var(--text-muted)]">
                        {t('pick_card.funds_escrow_desc', { amount: priceDisplay?.original ? `${priceDisplay.primary} (${priceDisplay.original})` : priceLabel })}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex gap-3">
                <Link
                  href="/my-purchases"
                  className={buttonClassName({ variant: 'primary', className: 'flex-1 px-6 py-3' })}
                >
                  {t('pick_card.view_in_my_purchases')}
                </Link>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setShowUnveilModal(false);
                    if (onUnveilClose) onUnveilClose();
                  }}
                  className="px-6 py-3 rounded-xl"
                >
                  {t('pick_card.close')}
                </Button>
              </div>
            </div>
      </BottomSheet>

      <style jsx>{`
        @keyframes fadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }
        .animate-fadeIn {
          animation: fadeIn 0.3s ease-in-out;
        }
      `}</style>
    </>
  );
}
