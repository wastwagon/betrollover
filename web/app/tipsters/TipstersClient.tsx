'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { TipsterCard, type TipsterCardData } from '@/components/TipsterCard';
import { TipsterCompareBar } from '@/components/TipsterCompareBar';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { EmptyState } from '@/components/EmptyState';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { PageHeader } from '@/components/PageHeader';
import { AdSlot } from '@/components/AdSlot';
import { useToast } from '@/hooks/useToast';
import { ErrorToast } from '@/components/ErrorToast';
import { SuccessToast } from '@/components/SuccessToast';
import { useT } from '@/context/LanguageContext';
import { getApiUrl } from '@/lib/site-config';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { AUTH_STORAGE_SYNC } from '@/lib/auth-storage-sync';
import { IconPackage, IconTarget, IconTrophy } from '@/components/ios/icons';
import { PullToRefresh } from '@/components/ios/PullToRefresh';
import { filterDiscoverySports, isFootballOnlyDiscovery } from '@/lib/football-only-discovery';
import { isHumanVipPackagesEnabled } from '@/lib/subscriptions-enabled';
import { buttonClassName } from '@/components/ui/Button';
import { Input, fieldControlClassName } from '@/components/ui/Input';

type Period = 'all_time' | 'monthly' | 'weekly';
type SportFilter = 'all' | 'football' | 'basketball' | 'rugby' | 'mma' | 'volleyball' | 'hockey' | 'american_football';

function mapLeaderboardToTipsterCard(entry: Record<string, unknown>, index: number): TipsterCardData {
  const rank = (entry.rank ?? entry.leaderboard_rank ?? index + 1) as number;
  const totalPredictions = (entry.total_predictions ?? entry.monthly_predictions ?? 0) as number;
  const totalWins = (entry.total_wins ?? entry.monthly_wins ?? 0) as number;
  const totalLosses =
    entry.total_losses != null ? (entry.total_losses as number) : Math.max(0, totalPredictions - totalWins);
  const roi = (entry.roi ?? 0) as number;
  const winRate = totalPredictions > 0 ? (totalWins / totalPredictions) * 100 : 0;
  return {
    id: entry.id as number,
    username: entry.username as string,
    display_name: entry.display_name as string,
    avatar_url: (entry.avatar_url as string | null) ?? null,
    bio: null,
    roi,
    win_rate: (entry.win_rate as number) ?? winRate,
    current_streak: 0,
    total_predictions: totalPredictions,
    total_wins: totalWins,
    total_losses: totalLosses,
    leaderboard_rank: rank,
    follower_count: (entry.follower_count as number | undefined) ?? 0,
    is_following: !!(entry.is_following as boolean | undefined),
    vip_package_id: (entry.vip_package_id as number | null | undefined) ?? null,
    is_ai: !!(entry.is_ai as boolean | undefined),
    is_verified: !!(entry.is_verified as boolean | undefined),
    tipster_type: (entry.tipster_type as string | null | undefined) ?? null,
    avg_rating: (entry.avg_rating as number | null | undefined) ?? null,
    review_count: (entry.review_count as number | null | undefined) ?? null,
    avg_odds: (entry.avg_odds as number | null | undefined) ?? null,
    form_points: typeof entry.form_points === 'number' ? entry.form_points : null,
  };
}

/** Leaderboard rows omit is_following — overlay from /me/following when signed in. */
async function withFollowingFlags(
  tipsters: TipsterCardData[],
  token: string | null,
): Promise<TipsterCardData[]> {
  if (!token || tipsters.length === 0) return tipsters;
  try {
    const res = await fetch(`${getApiUrl()}/tipsters/me/following`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return tipsters;
    const list = (await res.json()) as Array<{ username?: string }>;
    if (!Array.isArray(list)) return tipsters;
    const following = new Set(
      list
        .map((row) => (typeof row?.username === 'string' ? row.username.toLowerCase() : ''))
        .filter(Boolean),
    );
    return tipsters.map((t) => ({
      ...t,
      is_following: following.has(t.username.toLowerCase()),
    }));
  } catch {
    return tipsters;
  }
}

export default function TipstersPage({
  initialTipsters = [],
}: {
  initialTipsters?: TipsterCardData[] | Record<string, unknown>[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const t = useT();
  const [tipsters, setTipsters] = useState<TipsterCardData[]>(() => (initialTipsters as TipsterCardData[]) ?? []);
  const [loading, setLoading] = useState(initialTipsters.length === 0);
  const skipNextLoadingRef = useRef(initialTipsters.length > 0);
  const [search, setSearch] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('search') || '';
  });
  const [period, setPeriod] = useState<Period>('all_time');
  const [sportFilter, setSportFilter] = useState<SportFilter>('all');
  const [sortBy, setSortBy] = useState<'roi' | 'win_rate' | 'total_profit' | 'follower_count'>('roi');
  const [followLoading, setFollowLoading] = useState<number | null>(null);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const { showError, showSuccess, clearError, clearSuccess, error: toastError, success: toastSuccess } = useToast();

  useEffect(() => {
    const sync = () => setIsSignedIn(!!localStorage.getItem('token'));
    sync();
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'token' || e.key === null) sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(AUTH_STORAGE_SYNC, sync);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(AUTH_STORAGE_SYNC, sync);
    };
  }, [pathname]);

  const fetchTipsters = useCallback(
    (searchTerm?: string, sort?: string, periodVal?: Period, sport?: SportFilter) => {
      if (skipNextLoadingRef.current) skipNextLoadingRef.current = false;
      else setLoading(true);
      const token = localStorage.getItem('token');
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const p = periodVal ?? period;
      const s = sport ?? sportFilter;
      if (p === 'monthly' || p === 'weekly') {
        const params = new URLSearchParams({ period: p, limit: '50' });
        if (s && s !== 'all') params.set('sport', s);
        fetch(`${getApiUrl()}/leaderboard?${params}`, { headers, cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : { leaderboard: [] }))
          .then(async (data) => {
            const entries = (data.leaderboard || []) as Record<string, unknown>[];
            const mapped = entries.map((e, i) => mapLeaderboardToTipsterCard(e, i));
            setTipsters(await withFollowingFlags(mapped, token));
          })
          .catch(() => setTipsters([]))
          .finally(() => setLoading(false));
      } else {
        const params = new URLSearchParams({ limit: '50', sort_by: sort || sortBy, order: 'desc' });
        if (searchTerm?.trim()) params.set('search', searchTerm.trim());
        if (s && s !== 'all') params.set('sport', s);
        fetch(`${getApiUrl()}/tipsters?${params}`, { headers, cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : { tipsters: [] }))
          .then(async (data) => {
            const list = (data.tipsters || []) as TipsterCardData[];
            // Auth tipsters payload already has is_following; still overlay for cache/stale safety.
            setTipsters(await withFollowingFlags(list, token));
          })
          .catch(() => setTipsters([]))
          .finally(() => setLoading(false));
      }
    },
    [sortBy, period, sportFilter]
  );

  useEffect(() => {
    if (period === 'monthly' || period === 'weekly') {
      fetchTipsters(undefined, undefined, period, sportFilter);
      return;
    }
    const t = setTimeout(() => fetchTipsters(search, undefined, period, sportFilter), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [search, period, sportFilter, fetchTipsters]);

  const handleFollow = async (tipster: TipsterCardData) => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push(`/login?redirect=/tipsters`);
      return;
    }
    const isFollowing = tipster.is_following;
    setFollowLoading(tipster.id);
    setTipsters((prev) =>
      prev.map((t) =>
        t.id === tipster.id ? { ...t, is_following: !isFollowing, follower_count: Math.max(0, (t.follower_count ?? 0) + (isFollowing ? -1 : 1)) } : t
      )
    );
    try {
      const res = await fetch(`${getApiUrl()}/tipsters/${encodeURIComponent(tipster.username)}/follow`, {
        method: isFollowing ? 'DELETE' : 'POST',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const ok = res.ok || (res.status === 409 && !isFollowing);
      if (ok) {
        try { (await import('@/lib/analytics')).trackEvent(isFollowing ? 'unfollowed_tipster' : 'followed_tipster', { username: tipster.username }, token); } catch { /* noop */ }
        showSuccess(isFollowing ? t('tipster.toast_unfollowed') : t('tipster.toast_following'));
      } else {
        setTipsters((prev) =>
          prev.map((t) => (t.id === tipster.id ? { ...t, is_following: isFollowing, follower_count: tipster.follower_count ?? 0 } : t))
        );
        const err = await res.json().catch(() => ({}));
        showError(new Error(getApiErrorMessage(err, 'Failed to update follow')));
      }
    } catch (e) {
      setTipsters((prev) =>
        prev.map((t) => (t.id === tipster.id ? { ...t, is_following: isFollowing, follower_count: tipster.follower_count ?? 0 } : t))
      );
      showError(e instanceof Error ? e : new Error('Failed to update follow'));
    } finally {
      setFollowLoading(null);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      {toastError ? <ErrorToast error={toastError} onClose={clearError} /> : null}
      {toastSuccess ? <SuccessToast message={toastSuccess} onClose={clearSuccess} /> : null}
      <UnifiedHeader />
      <main className="section-ux-page w-full min-w-0">
        <PullToRefresh
          onRefresh={() => {
            fetchTipsters(search, sortBy, period, sportFilter);
            return Promise.resolve();
          }}
          disabled={loading}
        >
        <PageHeader
          label={t('nav.tipsters')}
          title={t('tipster.directory_title')}
          tagline={t('tipster.directory_tagline')}
        />
        {/* Full-width ad */}
        <div className="mb-6 w-full">
          <AdSlot zoneSlug="tipsters-full" fullWidth className="w-full max-w-3xl mx-auto" />
        </div>
        {/* Contextual smart buttons — no hamburger needed */}
        <div className="hidden sm:flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 mb-6 min-w-0 max-w-full">
          <Link
            href="/leaderboard"
            className={buttonClassName({ variant: 'secondary', size: 'sm', className: 'w-full sm:w-auto' })}
          >
            <IconTrophy className="w-4 h-4 shrink-0" aria-hidden /> {t('nav.leaderboard')}
          </Link>
          <Link
            href="/create-pick"
            className={buttonClassName({ variant: 'secondary', size: 'sm', className: 'w-full sm:w-auto' })}
          >
            <IconTarget className="w-4 h-4 shrink-0" aria-hidden /> {t('nav.create_pick')}
          </Link>
          {isSignedIn && isHumanVipPackagesEnabled() && (
            <Link
              href="/dashboard/subscription-packages"
              className={buttonClassName({ variant: 'secondary', size: 'sm', className: 'w-full sm:w-auto' })}
            >
              <IconPackage className="w-4 h-4 shrink-0" aria-hidden /> {t('tipster.subscription_packages')}
            </Link>
          )}
        </div>
        <div className="mb-8 w-full min-w-0 max-w-full">
          {/* Sport filter pills — hidden in football-only discovery */}
          {!isFootballOnlyDiscovery() ? (
          <div className="flex flex-nowrap sm:flex-wrap gap-2 mb-3 w-full min-w-0 overflow-x-auto overscroll-x-contain pb-1 scrollbar-hide -mx-1 px-1 touch-pan-x [-webkit-overflow-scrolling:touch] sm:mx-0 sm:px-0 sm:pb-0 sm:overflow-visible">
            {filterDiscoverySports([
              'all',
              'football',
              'basketball',
              'rugby',
              'mma',
              'volleyball',
              'hockey',
              'american_football',
            ] as SportFilter[]).map((key) => {
              const labelKey =
                key === 'all'
                  ? 'marketplace.filter_all_sports'
                  : (`nav.${key}` as 'nav.football');
              return (
              <button
                type="button"
                key={key}
                onClick={() => setSportFilter(key)}
                className={`inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                  sportFilter === key
                    ? 'bg-[var(--primary)] text-white'
                    : 'bg-[var(--fill-secondary)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <span>{t(labelKey)}</span>
              </button>
              );
            })}
          </div>
          ) : null}

          {/* Period tabs */}
          <div className="flex flex-nowrap sm:flex-wrap gap-2 mb-4 w-full min-w-0 overflow-x-auto overscroll-x-contain pb-1 scrollbar-hide -mx-1 px-1 touch-pan-x [-webkit-overflow-scrolling:touch] sm:mx-0 sm:px-0 sm:pb-0 sm:overflow-visible">
            {([
              { key: 'all_time' as Period,  label: t('tipster.period_alltime') },
              { key: 'monthly'  as Period,  label: t('tipster.period_monthly') },
              { key: 'weekly'   as Period,  label: t('tipster.period_weekly') },
            ]).map(({ key: p, label }) => (
              <button
                type="button"
                key={p}
                onClick={() => setPeriod(p)}
                className={`shrink-0 px-4 py-2 rounded-full font-medium text-sm transition-colors ${
                  period === p
                    ? 'bg-[var(--primary)] text-white'
                    : 'bg-[var(--fill-secondary)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {period === 'all_time' && (
            <div className="mt-4 flex flex-col sm:flex-row gap-3 sm:items-center min-w-0 max-w-full">
              <div className="w-full min-w-0 max-w-md">
                <Input
                  id="tipsters-search"
                  type="search"
                  placeholder={t('tipster.search_placeholder')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label={t('common.search')}
                />
              </div>
              <select
                id="tipsters-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className={fieldControlClassName(undefined, 'sm:w-auto sm:min-w-[200px]')}
                aria-label={t('common.filter')}
              >
                <option value="roi">{t('tipster.sort_roi')}</option>
                <option value="win_rate">{t('tipster.sort_win_rate')}</option>
                <option value="total_profit">{t('tipster.sort_profit')}</option>
                <option value="follower_count">{t('tipster.sort_followers')}</option>
              </select>
            </div>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 min-w-0">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <LoadingSkeleton key={i} count={1} className="h-48 rounded-2xl" />
            ))}
          </div>
        ) : tipsters.length === 0 ? (
          <EmptyState
            title={t('tipster.no_tipsters')}
            description={t('common.no_results')}
            actionLabel={t('error.go_home')}
            actionHref="/"
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 min-w-0">
            {tipsters.map((tip) => (
              <TipsterCard
                key={tip.id}
                tipster={tip}
                onFollow={() => handleFollow(tip)}
                followLoading={followLoading === tip.id}
                compareSelected={compareIds.includes(tip.id)}
                compareDisabled={compareIds.length >= 3}
                onCompareToggle={() => {
                  setCompareIds((prev) => {
                    if (prev.includes(tip.id)) return prev.filter((id) => id !== tip.id);
                    if (prev.length >= 3) return prev;
                    return [...prev, tip.id];
                  });
                }}
              />
            ))}
          </div>
        )}
        </PullToRefresh>
      </main>
      <TipsterCompareBar
        selected={tipsters.filter((tip) => compareIds.includes(tip.id))}
        onClear={() => setCompareIds([])}
        onRemove={(id) => setCompareIds((prev) => prev.filter((x) => x !== id))}
      />
    </div>
  );
}
