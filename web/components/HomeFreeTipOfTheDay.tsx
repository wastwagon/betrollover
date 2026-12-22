'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PickCard } from '@/components/PickCard';
import { getApiUrl } from '@/lib/site-config';
import { getPickCardSocialProps, mergeSocialCountsIntoList } from '@/lib/pick-card-social';
import { loginRedirectUrl } from '@/lib/login-redirect-path';
import { useT } from '@/context/LanguageContext';
import { isDiscoverySportAllowed } from '@/lib/football-only-discovery';
import { isFreeVipEnabled } from '@/lib/free-vip';
import { FreeVipTrackRecord } from '@/components/FreeVipTrackRecord';
import { FreeVipWaitlist } from '@/components/FreeVipWaitlist';
import {
  freeTipOfTheDayQuery,
  parseFreeTipItems,
  selectHomeTips,
} from '@/lib/free-tip-of-the-day';

interface Pick {
  id: number;
  matchDescription?: string;
  prediction?: string;
  odds?: number;
  matchDate?: string;
}

interface Tipster {
  id: number;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  isAi?: boolean;
  tipsterType?: string | null;
  winRate: number;
  roi?: number;
  totalPicks?: number;
  wonPicks?: number;
  lostPicks?: number;
  rank: number | null;
}

interface FreeTip {
  id: number;
  title: string;
  sport?: string;
  totalPicks: number;
  totalOdds: number;
  price: number;
  picks: Pick[];
  tipster?: Tipster | null;
  isFreeVip?: boolean;
  rolloverDay?: number | null;
  rolloverPlanDays?: number | null;
  bookmakerKey?: string | null;
  bookingCode?: string | null;
  bookingCodeCopyCount?: number;
  reactionCount?: number;
  hasReacted?: boolean;
  commentCount?: number;
}

/** Free VIP on: only Match Winner Tips (AccaSure1X2) slips. Off: one ranked free tip. */
function visibleFreeTips(items: FreeTip[]): FreeTip[] {
  return selectHomeTips(items.filter((item) => isDiscoverySportAllowed(item.sport)));
}

export function HomeFreeTipOfTheDay({
  initialFreeTips = [],
}: {
  initialFreeTips?: Record<string, unknown>[];
}) {
  const t = useT();
  const freeVipOn = isFreeVipEnabled();
  const seeded = visibleFreeTips(parseFreeTipItems<FreeTip>({ items: initialFreeTips }));
  const [tips, setTips] = useState<FreeTip[]>(seeded);
  const [loading, setLoading] = useState(seeded.length === 0);

  useEffect(() => {
    const api = getApiUrl();
    const token = localStorage.getItem('token');
    const auth = token ? { Authorization: `Bearer ${token}` } : undefined;

    fetch(`${api}/accumulators/free-tip-of-the-day?${freeTipOfTheDayQuery()}`, { headers: auth })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        setTips(visibleFreeTips(parseFreeTipItems<FreeTip>(payload)));
      })
      .catch(() => {
        if (seeded.length === 0) setTips([]);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <section className="py-12 md:py-16 border-t border-[var(--separator)] bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
        <div className="section-ux-gutter-wide w-full min-w-0">
          <h2 className="text-base font-semibold text-[var(--text)] mb-4 sm:mb-6 sm:text-lg md:text-xl">
            {freeVipOn ? t('free_vip.section_title') : t('home.free_tip')}
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:gap-4 min-w-0 max-w-md">
            <div className="h-40 sm:h-44 rounded-2xl bg-[var(--card)] animate-pulse border border-[var(--separator)]" />
          </div>
        </div>
      </section>
    );
  }

  if (tips.length === 0) return null;

  const freeVipTips = tips.filter((item) => item.isFreeVip);
  const rankedTips = tips.filter((item) => !item.isFreeVip);
  const hasFreeVip = freeVipOn || freeVipTips.length > 0;

  const renderCard = (item: FreeTip) => (
    <div key={item.id} className="min-w-0">
      {item.rolloverDay ? (
        <div className="flex items-center justify-between gap-2 mb-2 text-xs">
          <span className="inline-flex items-center px-2.5 py-1 rounded-sm bg-[var(--primary)]/10 text-[var(--primary)] font-semibold">
            {t('free_vip.rollover_day', {
              day: String(item.rolloverDay),
              total: String(item.rolloverPlanDays ?? 7),
            })}
          </span>
          <Link href="/rollover" className="font-medium text-[var(--primary)] hover:underline">
            {t('free_vip.rollover_link')}
          </Link>
        </div>
      ) : null}
      <PickCard
        id={item.id}
        title={item.title}
        sport={item.sport}
        totalPicks={item.totalPicks}
        totalOdds={item.totalOdds}
        price={0}
        picks={item.picks}
        tipster={
          item.tipster
            ? {
                ...item.tipster,
                totalPicks: item.tipster.totalPicks ?? 0,
                wonPicks: item.tipster.wonPicks ?? 0,
                lostPicks: item.tipster.lostPicks ?? 0,
              }
            : null
        }
        isFreeVip={!!item.isFreeVip}
        viewOnly
        picksRevealed
        detailsHref={`/coupons/${item.id}`}
        onPurchase={() => {}}
        bookmakerKey={item.bookmakerKey}
        bookingCode={item.bookingCode}
        bookingCodeCopyCount={item.bookingCodeCopyCount ?? 0}
        {...getPickCardSocialProps(item, {
          onCountsChange: (pickId, counts) =>
            setTips((prev) => mergeSocialCountsIntoList(prev, pickId, counts)),
          loginRedirectPath: loginRedirectUrl('/'),
        })}
      />
    </div>
  );

  return (
    <section
      id="free-vip"
      className="py-12 md:py-16 border-t border-[var(--separator)] bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden scroll-mt-20"
    >
      <div className="section-ux-gutter-wide w-full min-w-0">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-6">
          <div className="min-w-0">
            <span className="inline-block px-3 py-1 rounded-[var(--radius-xs)] bg-[var(--accent)]/20 text-[var(--text)] text-xs font-semibold mb-2">
              {hasFreeVip ? t('free_vip.badge') : t('home.free_tip_badge_free')}
            </span>
            <h2 className="text-base font-semibold text-[var(--text)] sm:text-lg md:text-xl">
              {hasFreeVip ? t('free_vip.section_title') : t('home.free_tip')}
            </h2>
            <p className="text-sm text-[var(--text-muted)] mt-0.5 max-w-2xl">
              {hasFreeVip ? t('free_vip.section_sub') : t('home.free_tip_sub')}
            </p>
          </div>
          <Link
            href="/marketplace"
            className="text-sm font-medium text-[var(--primary)] hover:underline shrink-0 w-fit"
          >
            {t('home.free_tip_browse_all')}
          </Link>
        </div>

        {freeVipOn && freeVipTips.length === 1 ? (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,440px)_1fr] lg:items-start gap-4 sm:gap-5 min-w-0">
            <div className="min-w-0">{renderCard(freeVipTips[0])}</div>
            <div className="flex flex-col gap-4 min-w-0">
              <FreeVipTrackRecord className="mb-0" />
              <FreeVipWaitlist source="home" className="mt-0 max-w-none" />
            </div>
          </div>
        ) : (
          <>
            {freeVipOn ? <FreeVipTrackRecord /> : null}

            {freeVipTips.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 min-w-0 max-w-5xl">
                {freeVipTips.map(renderCard)}
              </div>
            ) : null}

            {freeVipOn ? <FreeVipWaitlist source="home" /> : null}
          </>
        )}

        {!freeVipOn && rankedTips.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 sm:gap-4 min-w-0 max-w-md">
            {rankedTips.map(renderCard)}
          </div>
        ) : null}
      </div>
    </section>
  );
}
