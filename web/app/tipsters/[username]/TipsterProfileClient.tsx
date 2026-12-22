'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { AdSlot } from '@/components/AdSlot';
import { PickCard } from '@/components/PickCard';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { EmptyState } from '@/components/EmptyState';
import { useToast } from '@/hooks/useToast';
import { ErrorToast } from '@/components/ErrorToast';
import { SuccessToast } from '@/components/SuccessToast';
import { getApiUrl, getAvatarUrl, shouldUnoptimizeGoogleAvatar } from '@/lib/site-config';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { formatProfitUnits, formatRoiPercent } from '@/lib/tipster-profit';
import { useT } from '@/context/LanguageContext';
import { FollowersCountButton } from '@/components/TipsterFollowersModal';
import { ShareCardBar } from '@/components/ShareCardBar';
import { AiTipsterBadge } from '@/components/AiTipsterBadge';
import { VerifiedTipsterBadge } from '@/components/VerifiedTipsterBadge';
import { EscrowTrustCallout } from '@/components/EscrowTrustCallout';
import { PullToRefresh } from '@/components/ios/PullToRefresh';
import { TipsterTrustStrip, type TipsterReviewSnippet } from '@/components/TipsterTrustStrip';
import { getPickCardSocialProps, mergeSocialCountsIntoList } from '@/lib/pick-card-social';
import { PICK_CARDS_GRID } from '@/lib/pick-card-layout';
import { loginRedirectUrl } from '@/lib/login-redirect-path';
import type { PickSocialCounts } from '@/components/pick-social/PickSocialBar';
import { useCurrency } from '@/context/CurrencyContext';
import { isSubscriptionsEnabled } from '@/lib/subscriptions-enabled';
import { isVipRosterUsername } from '@/lib/tipster-kind';
import { TIPSTER_ACTIVE_WITHIN_DAYS, TIPSTER_FORM_POST_CAP } from '@betrollover/shared-types';
import { FollowPushNudge } from '@/components/FollowPushNudge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ios/SegmentedControl';
import { VipPackageCadenceNote, VipPackageChannelBadge } from '@/components/VipPackageChannelBadge';

interface Pick {
  id?: number;
  matchDescription?: string;
  prediction?: string;
  odds?: number;
  matchDate?: string | Date;
}

interface Tipster {
  id: number;
  displayName: string;
  username: string;
  winRate: number;
  totalPicks: number;
  wonPicks: number;
  lostPicks: number;
  rank: number;
}

interface MarketplaceCoupon {
  id: number;
  title: string;
  sport?: string;
  totalOdds: number;
  totalPicks: number;
  price: number;
  purchaseCount?: number;
  picks: Pick[];
  tipster?: Tipster | null;
  createdAt?: string;
  status?: string;
  result?: string;
  /** false = API withheld leg details until purchase or subscription. */
  picksRevealed?: boolean;
  requiresSubscription?: boolean;
  bookmakerKey?: string | null;
  bookingCode?: string | null;
  bookingCodeCopyCount?: number;
  reactionCount?: number;
  hasReacted?: boolean;
  commentCount?: number;
}

function patchProfileCoupons(
  setProfile: React.Dispatch<React.SetStateAction<TipsterProfile | null>>,
  listKey: 'marketplace_coupons' | 'archived_coupons',
  pickId: number,
  counts: PickSocialCounts,
) {
  setProfile((prev) => {
    if (!prev) return prev;
    const list = prev[listKey] ?? [];
    return { ...prev, [listKey]: mergeSocialCountsIntoList(list, pickId, counts) };
  });
}

interface SubscriptionPackage {
  id: number;
  name: string;
  price: number;
  durationDays: number;
  channel?: 'house' | 'tipster';
  includedSlipsPerPeriod?: number | null;
}

type TipsterPerformancePeriod = 'all' | 'week' | 'month' | 'd60' | 'd90';

const TIPSTER_PERFORMANCE_OPTIONS: TipsterPerformancePeriod[] = ['all', 'week', 'month', 'd90'];

const TIPSTER_PERFORMANCE_LABELS: Record<TipsterPerformancePeriod, string> = {
  all: 'tipster.period_alltime',
  week: 'tipster.period_weekly',
  month: 'tipster.period_monthly',
  d60: 'tipster.performance_60d',
  d90: 'tipster.performance_90d',
};

function tipsterProfileQuery(period: TipsterPerformancePeriod, postedRange: { from: string; to: string } | null): string {
  if (postedRange?.from && postedRange?.to) {
    return `?from=${encodeURIComponent(postedRange.from)}&to=${encodeURIComponent(postedRange.to)}`;
  }
  if (period === 'all') return '';
  return `?performance=${encodeURIComponent(period)}`;
}

export interface TipsterProfile {
  tipster: {
    id: number;
    user_id?: number | null;
    username: string;
    display_name: string;
    avatar_url: string | null;
    bio: string | null;
    /** Platform AI tipster */
    is_ai?: boolean;
    is_verified?: boolean;
    tipster_type?: string | null;
    total_predictions: number;
    total_wins: number;
    total_losses: number;
    win_rate: number;
    roi: number;
    current_streak: number;
    best_streak?: number | null;
    worst_streak?: number | null;
    leaderboard_rank: number | null;
    form_points?: number | null;
    follower_count?: number;
    total_profit?: number;
    avg_odds?: number;
  };
  marketplace_coupons: MarketplaceCoupon[];
  /** True when live VIP slips exist but this viewer is not a subscriber. */
  live_vip_locked?: boolean;
  archived_coupons?: MarketplaceCoupon[];
  /** Total settled count (won/lost/void) for Archive tab label. Matches archived_coupons length. */
  archived_settled_count?: number;
  is_following: boolean;
  performance_period?: TipsterPerformancePeriod | null;
  posted_date_range?: { from: string; to: string } | null;
}

export default function TipsterProfileClient({
  initialProfile = null,
}: {
  initialProfile?: TipsterProfile | null;
}) {
  const params = useParams();
  const router = useRouter();
  const t = useT();
  const username = params.username as string;
  const [profile, setProfile] = useState<TipsterProfile | null>(initialProfile);
  const [loading, setLoading] = useState(!initialProfile);
  const [followLoading, setFollowLoading] = useState(false);
  const [followPushTrigger, setFollowPushTrigger] = useState(0);
  const [avatarError, setAvatarError] = useState(false);
  const [purchasedIds, setPurchasedIds] = useState<Set<number>>(new Set());
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [purchasing, setPurchasing] = useState<number | null>(null);
  const [unveilCouponId, setUnveilCouponId] = useState<number | null>(null);
  const [couponFilter, setCouponFilter] = useState<'active' | 'archive'>('active');
  const [sportFilter, setSportFilter] = useState<string>('all');
  const [subscriptionPackages, setSubscriptionPackages] = useState<SubscriptionPackage[]>([]);
  const [subscribeLoading, setSubscribeLoading] = useState<number | null>(null);
  const [subscribedPackageIds, setSubscribedPackageIds] = useState<Set<number>>(new Set());
  const [isAuthed, setIsAuthed] = useState(false);
  const [viewerIsAdmin, setViewerIsAdmin] = useState(false);
  const [reviewSummary, setReviewSummary] = useState<{ avg: number; total: number } | null>(null);
  const [reviewItems, setReviewItems] = useState<TipsterReviewSnippet[]>([]);
  const [ratingHistogram, setRatingHistogram] = useState<Partial<Record<1 | 2 | 3 | 4 | 5, number>> | null>(null);
  const { format } = useCurrency();
  const [performancePeriod, setPerformancePeriod] = useState<TipsterPerformancePeriod>('all');
  /** Applied calendar range (coupon posted date); takes precedence over preset `performance` in the API. */
  const [postedRange, setPostedRange] = useState<{ from: string; to: string } | null>(null);
  const [dateFromDraft, setDateFromDraft] = useState('');
  const [dateToDraft, setDateToDraft] = useState('');
  const { showError, showSuccess, clearError, clearSuccess, error: toastError, success: toastSuccess } = useToast();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (new URLSearchParams(window.location.search).get('tab') === 'archive') {
      setCouponFilter('archive');
    }
  }, []);

  const setCouponTab = useCallback((next: 'active' | 'archive') => {
    setCouponFilter(next);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (next === 'archive') url.searchParams.set('tab', 'archive');
    else url.searchParams.delete('tab');
    const qs = url.searchParams.toString();
    window.history.replaceState(null, '', `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`);
  }, []);

  const syncFollowingFromMe = useCallback((token: string, tipsterUsername: string) => {
    fetch(`${getApiUrl()}/tipsters/me/following`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((list) => {
        if (!Array.isArray(list)) return;
        const following = list.some(
          (row: { username?: string }) =>
            typeof row?.username === 'string' &&
            row.username.toLowerCase() === tipsterUsername.toLowerCase(),
        );
        // Only upgrade false→true (fixes stale/anonymous profile cache). Never downgrade
        // over an optimistic follow click or a correct profile payload.
        if (!following) return;
        setProfile((prev) => (prev && !prev.is_following ? { ...prev, is_following: true } : prev));
      })
      .catch(() => {});
  }, []);

  const refetchProfile = useCallback(() => {
    const token = localStorage.getItem('token');
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const q = tipsterProfileQuery(performancePeriod, postedRange);
    fetch(`${getApiUrl()}/tipsters/${encodeURIComponent(username)}${q}`, {
      headers,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => {
        if (p) setProfile(p);
        if (token) syncFollowingFromMe(token, username);
      })
      .catch(() => {});
  }, [username, performancePeriod, postedRange, syncFollowingFromMe]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const token = localStorage.getItem('token');
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const q = tipsterProfileQuery(performancePeriod, postedRange);

    fetch(`${getApiUrl()}/tipsters/${encodeURIComponent(username)}${q}`, {
      headers,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => {
        if (cancelled) return;
        setProfile(p);
        if (token) syncFollowingFromMe(token, username);
        if (p?.tipster?.id) {
          fetch(`${getApiUrl()}/reviews/tipster/${p.tipster.id}?limit=100`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (cancelled || !d) return;
              setReviewSummary({ avg: d.avg, total: d.total });
              const items = Array.isArray(d.items) ? d.items : [];
              setReviewItems(items);
              const hist: Partial<Record<1 | 2 | 3 | 4 | 5, number>> = {};
              for (const item of items) {
                const star = Math.round(Number(item.rating)) as 1 | 2 | 3 | 4 | 5;
                if (star >= 1 && star <= 5) hist[star] = (hist[star] ?? 0) + 1;
              }
              setRatingHistogram(Object.keys(hist).length > 0 ? hist : null);
            })
            .catch(() => {});
        } else {
          setReviewSummary(null);
          setReviewItems([]);
          setRatingHistogram(null);
        }
      })
      .catch(() => {
        if (!cancelled) setProfile(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [username, performancePeriod, postedRange, syncFollowingFromMe]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    setIsAuthed(!!token);
    if (!token) return;
    Promise.all([
      fetch(`${getApiUrl()}/wallet/balance`, { headers: { Authorization: `Bearer ${token}` } }).then((r) =>
        r.ok ? r.json() : null,
      ),
      fetch(`${getApiUrl()}/accumulators/purchased`, { headers: { Authorization: `Bearer ${token}` } }).then((r) =>
        r.ok ? r.json() : [],
      ),
      fetch(`${getApiUrl()}/users/me`, { headers: { Authorization: `Bearer ${token}` } }).then((r) =>
        r.ok ? r.json() : null,
      ),
    ]).then(([walletData, purchasedData, me]) => {
      if (walletData) setWalletBalance(Number(walletData.balance));
      if (Array.isArray(purchasedData)) {
        setPurchasedIds(new Set(purchasedData.map((p: any) => p.accumulatorId || p.pick?.id)));
      }
      setViewerIsAdmin(me?.role === 'admin');
    });
  }, [profile?.marketplace_coupons?.length]);

  useEffect(() => {
    if (!username) return;
    fetch(`${getApiUrl()}/subscriptions/packages/by-username/${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((arr: SubscriptionPackage[]) => setSubscriptionPackages(Array.isArray(arr) ? arr : []))
      .catch(() => setSubscriptionPackages([]));
  }, [username]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch(`${getApiUrl()}/subscriptions/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : []))
      .then((arr: { packageId?: number; package?: { id?: number } }[]) => {
        const ids = new Set<number>();
        (Array.isArray(arr) ? arr : []).forEach((s) => {
          const pkgId = s.package?.id ?? s.packageId;
          if (pkgId && (s as { status?: string }).status === 'active') ids.add(pkgId);
        });
        setSubscribedPackageIds(ids);
      })
      .catch(() => {});
  }, [profile?.tipster?.id]);

  const handleSubscribe = async (packageId: number) => {
    const token = localStorage.getItem('token');
    const checkoutPath = `/subscriptions/checkout?packageId=${packageId}&fromTipster=${encodeURIComponent(username)}`;
    if (!token) {
      router.push(`/login?redirect=${encodeURIComponent(checkoutPath)}`);
      return;
    }
    const pkg = subscriptionPackages.find((p) => p.id === packageId);
    if (!pkg) return;
    // Unknown balance or insufficient funds: route to checkout where top-up+return flow is handled.
    if (pkg.price > 0 && (walletBalance === null || walletBalance < pkg.price)) {
      router.push(checkoutPath);
      return;
    }
    setSubscribeLoading(packageId);
    try {
      const res = await fetch(`${getApiUrl()}/subscriptions/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ packageId }),
      });
      if (res.ok) {
        const { hapticSuccess } = await import('@/lib/haptic');
        hapticSuccess();
        showSuccess(t('tipster.toast_subscribed', { name: pkg.name }));
        setSubscribedPackageIds((prev) => new Set(Array.from(prev).concat(packageId)));
        const walletRes = await fetch(`${getApiUrl()}/wallet/balance`, { headers: { Authorization: `Bearer ${token}` } });
        if (walletRes.ok) {
          const d = await walletRes.json();
          setWalletBalance(Number(d.balance));
        }
      } else {
        const err = await res.json().catch(() => ({}));
        showError(new Error(getApiErrorMessage(err, 'Subscribe failed')));
      }
    } catch (e: any) {
      showError(e);
    } finally {
      setSubscribeLoading(null);
    }
  };

  const handleFollow = async () => {
    if (followLoading || !profile) return;
    const token = localStorage.getItem('token');
    if (!token) {
      router.push(`/login?redirect=/tipsters/${username}`);
      return;
    }
    setFollowLoading(true);
    const isFollowing = !!profile.is_following;
    const nextFollowing = !isFollowing;
    // Optimistic — SSR/cached profile often has is_following: false even when followed.
    setProfile((prev) => (prev ? { ...prev, is_following: nextFollowing } : prev));
    try {
      const res = await fetch(`${getApiUrl()}/tipsters/${encodeURIComponent(username)}/follow`, {
        method: isFollowing ? 'DELETE' : 'POST',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.ok || (res.status === 409 && nextFollowing)) {
        try { (await import('@/lib/analytics')).trackEvent(isFollowing ? 'unfollowed_tipster' : 'followed_tipster', { username }, token); } catch { /* noop */ }
        setProfile((prev) => (prev ? { ...prev, is_following: nextFollowing } : prev));
        showSuccess(isFollowing ? t('tipster.toast_unfollowed') : t('tipster.toast_following'));
        if (nextFollowing) setFollowPushTrigger((n) => n + 1);
      } else {
        setProfile((prev) => (prev ? { ...prev, is_following: isFollowing } : prev));
        const err = await res.json().catch(() => ({}));
        showError(new Error(getApiErrorMessage(err, 'Failed to update follow')));
      }
    } catch (e) {
      setProfile((prev) => (prev ? { ...prev, is_following: isFollowing } : prev));
      showError(e instanceof Error ? e : new Error('Failed to update follow'));
    } finally {
      setFollowLoading(false);
    }
  };

  const purchase = async (id: number) => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push(`/login?redirect=/tipsters/${username}`);
      return;
    }
    const coupon = profile?.marketplace_coupons?.find((c) => c.id === id);
    if (!coupon) return;
    if (coupon.price > 0 && (walletBalance === null || walletBalance < coupon.price)) {
      router.push(`/wallet?continue=${encodeURIComponent(`/tipsters/${username}`)}`);
      return;
    }
    setPurchasing(id);
    try {
      const res = await fetch(`${getApiUrl()}/accumulators/${id}/purchase`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const purchased = await res.json().catch(() => null);
        try { (await import('@/lib/analytics')).trackEvent('coupon_purchased', { couponId: id, tipsterUsername: username }, token); } catch { /* noop */ }
        const { hapticSuccess } = await import('@/lib/haptic');
        hapticSuccess();
        showSuccess(t('tipster.toast_pick_purchased'));
        setPurchasedIds((prev) => new Set([...Array.from(prev), id]));
        const walletRes = await fetch(`${getApiUrl()}/wallet/balance`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (walletRes.ok) {
          const data = await walletRes.json();
          setWalletBalance(Number(data.balance));
        }
        const fullPicks =
          purchased &&
          typeof purchased === 'object' &&
          Array.isArray((purchased as { picks?: unknown }).picks)
            ? (purchased as { picks: MarketplaceCoupon['picks'] }).picks
            : null;
        if (fullPicks) {
          setProfile((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              marketplace_coupons: prev.marketplace_coupons.map((c) =>
                c.id === id ? { ...c, picks: fullPicks } : c,
              ),
            };
          });
        }
        setUnveilCouponId(id);
      } else {
        const err = await res.json().catch(() => ({}));
        showError(new Error(getApiErrorMessage(err, 'Purchase failed')));
      }
    } catch (e: any) {
      showError(e);
    } finally {
      setPurchasing(null);
    }
  };

  // Hooks must be called unconditionally before any early return
  const marketplaceCoupons = useMemo(() => profile?.marketplace_coupons ?? [], [profile?.marketplace_coupons]);
  const archivedCoupons = useMemo(() => profile?.archived_coupons ?? [], [profile?.archived_coupons]);

  const availableSports = useMemo(() => {
    const allCoupons = [...marketplaceCoupons, ...archivedCoupons];
    const sportSet = new Set<string>();
    allCoupons.forEach((c) => { if (c.sport) sportSet.add(c.sport); });
    return Array.from(sportSet).sort();
  }, [marketplaceCoupons, archivedCoupons]);

  const filteredActive = useMemo(() => {
    if (sportFilter === 'all') return marketplaceCoupons;
    return marketplaceCoupons.filter((c) => c.sport === sportFilter);
  }, [marketplaceCoupons, sportFilter]);

  const filteredArchive = useMemo(() => {
    if (sportFilter === 'all') return archivedCoupons;
    return archivedCoupons.filter((c) => c.sport === sportFilter);
  }, [archivedCoupons, sportFilter]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
        <UnifiedHeader />
        <main className="section-ux-page w-full min-w-0">
          <LoadingSkeleton
            count={8}
            variant="cards"
            cardsGridClassName={`${PICK_CARDS_GRID} pb-8`}
          />
        </main>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
        <UnifiedHeader />
        <main className="section-ux-page w-full min-w-0">
          <EmptyState
            title={t('tipster.not_found')}
            description={t('tipster.not_found_sub')}
            actionLabel={t('tipster.browse_tipsters')}
            actionHref="/tipsters"
          />
        </main>
      </div>
    );
  }

  const SPORT_META: Record<string, { label: string }> = {
    Football: { label: 'Football' },
    Basketball: { label: 'Basketball' },
    Rugby: { label: 'Rugby' },
    MMA: { label: 'MMA' },
    Volleyball: { label: 'Volleyball' },
    Hockey: { label: 'Hockey' },
    'American Football': { label: 'American Football' },
    Tennis: { label: 'Tennis' },
    'Multi-Sport': { label: 'Multi-Sport' },
  };

  const { tipster, marketplace_coupons, archived_coupons = [], is_following } = profile;

  const settledCount = (tipster.total_wins ?? 0) + (tipster.total_losses ?? 0);
  const hasSettledPicks = settledCount > 0;
  const roiDisplay = hasSettledPicks ? formatRoiPercent(tipster.roi) : '—';
  const profitDisplay = hasSettledPicks
    ? t('tipster.roi_amount', { units: formatProfitUnits(tipster.roi, settledCount) })
    : null;
  const winRateDisplay = hasSettledPicks ? `${Number(tipster.win_rate).toFixed(1)}%` : '—';
  const roiColor = tipster.roi > 0 ? 'text-[var(--success)]' : tipster.roi < 0 ? 'text-[var(--destructive)]' : 'text-[var(--text)]';
  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full">
      {toastError ? <ErrorToast error={toastError} onClose={clearError} /> : null}
      {toastSuccess ? <SuccessToast message={toastSuccess} onClose={clearSuccess} /> : null}
      <UnifiedHeader />
      <main className="min-h-[calc(100vh-8rem)] w-full min-w-0 bg-[var(--bg)]">
        <PullToRefresh
          onRefresh={() => {
            refetchProfile();
            return Promise.resolve();
          }}
          disabled={loading}
        >
        <div className="section-ux-page w-full min-w-0">
          <Link href="/tipsters" className="inline-block text-sm text-[var(--primary)] hover:underline mb-4">
            {t('tipster.back_to_tipsters')}
          </Link>

          <div className="mb-6">
            <AdSlot zoneSlug="tipster-profile-full" fullWidth className="w-full max-w-3xl" />
          </div>

          <div className="rounded-[var(--radius-lg)] p-6 md:p-8 mb-8 bg-[var(--card)] border border-[var(--separator)] min-w-0 max-w-full">
            <div className="flex flex-col sm:flex-row gap-6 items-start min-w-0">
              <div className="flex flex-col items-center gap-2 shrink-0">
                <div className="w-24 h-24 rounded-full overflow-hidden bg-[var(--fill-secondary)] border border-[var(--separator)]">
                {tipster.avatar_url && !avatarError ? (
                  <Image
                    src={getAvatarUrl(tipster.avatar_url, 96)!}
                    alt={tipster.display_name}
                    width={96}
                    height={96}
                    className="w-full h-full object-cover"
                    unoptimized={shouldUnoptimizeGoogleAvatar(getAvatarUrl(tipster.avatar_url, 96))}
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-3xl font-display font-bold text-[var(--primary)] bg-[var(--primary-light)]">
                    {tipster.display_name.charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
              <Button
                type="button"
                onClick={handleFollow}
                disabled={followLoading}
                variant={is_following ? 'secondary' : 'primary'}
                size="sm"
                className="w-full sm:w-auto"
              >
                {followLoading ? '...' : is_following ? t('tipster.following') : t('tipster.follow')}
              </Button>
            </div>
              <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-2 min-w-0">
                <h1 className="font-display text-display-sm sm:text-display-md text-[var(--text)] min-w-0 break-words">{tipster.display_name}</h1>
                {tipster.is_ai ? <AiTipsterBadge tipsterType={tipster.tipster_type} /> : null}
                {!tipster.is_ai && tipster.is_verified ? <VerifiedTipsterBadge /> : null}
                <span className="text-sm font-medium text-[var(--text-muted)] shrink-0">@{tipster.username}</span>
                {tipster.leaderboard_rank != null && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-xs)] text-xs font-semibold bg-[var(--accent-light)] text-[var(--accent)]"
                    title={t('tipster.leaderboard_rank_title', { days: String(TIPSTER_ACTIVE_WITHIN_DAYS) })}
                  >
                    {t('tipster.rank_prefix')}{tipster.leaderboard_rank}
                  </span>
                )}
                {tipster.form_points != null && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-xs)] text-xs font-semibold bg-[var(--primary)]/10 text-[var(--primary)]"
                    title={t('leaderboard.form_hint', {
                      days: String(TIPSTER_ACTIVE_WITHIN_DAYS),
                      cap: String(TIPSTER_FORM_POST_CAP),
                    })}
                  >
                    {t('leaderboard.form_col')} {tipster.form_points}
                  </span>
                )}
                <FollowersCountButton
                  count={tipster.follower_count ?? 0}
                  tipsterUsername={tipster.username}
                  tipsterDisplayName={tipster.display_name}
                  className="text-sm text-[var(--text-muted)]"
                  onFollowersMutate={refetchProfile}
                />
                <ShareCardBar
                  path={`/tipsters/${encodeURIComponent(tipster.username)}`}
                  shareText={`${tipster.display_name} (@${tipster.username}) — BetRollover`}
                  source="tipster_profile"
                  compact
                />
              </div>
              {/* Sport specialization badges */}
              {availableSports.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {availableSports.map((s) => {
                    const meta = SPORT_META[s];
                    if (!meta) return null;
                    return (
                      <span key={s} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-xs)] text-xs font-medium bg-[var(--fill-secondary)] text-[var(--text-muted)] border border-[var(--separator)]">
                        {meta.label}
                      </span>
                    );
                  })}
                </div>
              )}
              {tipster.bio && <p className="text-[var(--text-muted)] mb-4 leading-relaxed">{tipster.bio}</p>}
              <div className="mb-4 min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-tertiary)] mb-2">
                  {t('tipster.performance_period_label')}
                </p>
                <div className="flex flex-wrap gap-1.5 p-1 rounded-[var(--radius)] bg-[var(--fill-secondary)] border border-[var(--separator)]">
                  {TIPSTER_PERFORMANCE_OPTIONS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setPostedRange(null);
                        setPerformancePeriod(key);
                      }}
                      className={`px-2.5 sm:px-3 py-1.5 rounded-[var(--radius-sm)] text-xs sm:text-sm font-medium transition-colors ${
                        !postedRange && performancePeriod === key
                          ? 'bg-[var(--primary)] text-white'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {t(TIPSTER_PERFORMANCE_LABELS[key])}
                    </button>
                  ))}
                </div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-tertiary)] mt-4 mb-2">
                  {t('tipster.posted_date_filter_label')}
                </p>
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3 p-3 rounded-[var(--radius)] bg-[var(--bg)] border border-[var(--separator)]">
                  <div className="w-full sm:w-auto sm:min-w-[10rem] shrink-0">
                    <Input
                      id="tipster-date-from"
                      label={t('tipster.date_from')}
                      type="date"
                      value={dateFromDraft}
                      onChange={(e) => setDateFromDraft(e.target.value)}
                    />
                  </div>
                  <div className="w-full sm:w-auto sm:min-w-[10rem] shrink-0">
                    <Input
                      id="tipster-date-to"
                      label={t('tipster.date_to')}
                      type="date"
                      value={dateToDraft}
                      onChange={(e) => setDateToDraft(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      onClick={() => {
                        if (!dateFromDraft || !dateToDraft) {
                          showError(new Error(t('tipster.posted_date_both_required')));
                          return;
                        }
                        if (dateFromDraft > dateToDraft) {
                          showError(new Error(t('tipster.posted_date_invalid_order')));
                          return;
                        }
                        const a = new Date(`${dateFromDraft}T12:00:00Z`);
                        const b = new Date(`${dateToDraft}T12:00:00Z`);
                        const span = Math.floor((b.getTime() - a.getTime()) / 86400000) + 1;
                        if (span > 366) {
                          showError(new Error(t('tipster.posted_date_max_span')));
                          return;
                        }
                        setPostedRange({ from: dateFromDraft, to: dateToDraft });
                      }}
                      size="sm"
                    >
                      {t('tipster.posted_date_apply')}
                    </Button>
                    {postedRange ? (
                      <Button
                        type="button"
                        onClick={() => {
                          setPostedRange(null);
                          setPerformancePeriod('all');
                        }}
                        variant="secondary"
                        size="sm"
                      >
                        {t('tipster.posted_date_clear')}
                      </Button>
                    ) : null}
                  </div>
                </div>
                {postedRange ? (
                  <p className="text-[10px] text-[var(--text-muted)] mt-2 opacity-90">
                    {t('tipster.performance_posted_hint', { from: postedRange.from, to: postedRange.to })}
                  </p>
                ) : performancePeriod !== 'all' ? (
                  <p className="text-[10px] text-[var(--text-muted)] mt-2 opacity-90">{t('tipster.performance_settled_hint')}</p>
                ) : null}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-px mb-4 min-w-0 rounded-[var(--radius)] overflow-hidden border border-[var(--separator)] bg-[var(--separator)]">
                <div className="bg-[var(--card)] p-3" title={t('tipster.roi_hint')}>
                  <span className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{t('tipster.roi')}</span>
                  <p className={`font-display font-semibold text-base ${roiColor}`} title={!hasSettledPicks && tipster.total_predictions ? t('tipster.stats_update') : undefined}>{roiDisplay}</p>
                  {profitDisplay ? (
                    <p className="text-[11px] text-[var(--text-muted)] tabular-nums" title={t('tipster.profit_hint', { n: String(settledCount) })}>
                      {profitDisplay}
                    </p>
                  ) : null}
                </div>
                <div className="bg-[var(--card)] p-3">
                  <span className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{t('tipster.win_rate')}</span>
                  <p className="font-display font-semibold text-base text-[var(--text)]" title={!hasSettledPicks && tipster.total_predictions ? t('tipster.stats_update') : undefined}>{winRateDisplay}</p>
                </div>
                <div className="bg-[var(--card)] p-3">
                  <span className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{t('tipster.won_lost')}</span>
                  <p className="font-display font-semibold text-base text-[var(--text)]">
                    {tipster.total_wins}W / {tipster.total_losses}L
                  </p>
                </div>
                <div className="bg-[var(--card)] p-3">
                  <span className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{t('tipster.best_streak')}</span>
                  <p className="font-display font-semibold text-base text-[var(--text)]">
                    {tipster.best_streak != null && tipster.best_streak > 0
                      ? `${tipster.best_streak}W`
                      : '—'}
                  </p>
                </div>
                <div className="bg-[var(--card)] p-3" title={t('tipster.current_streak_hint')}>
                  <span className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{t('tipster.current_streak')}</span>
                  <p
                    className={`font-display font-semibold text-base ${
                      tipster.current_streak > 0 ? 'text-[var(--success)]' : 'text-[var(--text)]'
                    }`}
                  >
                    {tipster.current_streak > 0 ? `${tipster.current_streak}W` : '—'}
                  </p>
                </div>
                <div className="bg-[var(--card)] p-3" title={t('tipster.worst_streak_hint')}>
                  <span className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{t('tipster.worst_streak')}</span>
                  <p
                    className={`font-display font-semibold text-base ${
                      tipster.worst_streak != null && tipster.worst_streak > 0
                        ? 'text-[var(--destructive)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {tipster.worst_streak != null && tipster.worst_streak > 0
                      ? `${tipster.worst_streak}L`
                      : '—'}
                  </p>
                </div>
                <div className="bg-[var(--card)] p-3">
                  <span className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{t('tipster.predictions')}</span>
                  <p className="font-display font-semibold text-base text-[var(--text)]">{tipster.total_predictions}</p>
                </div>
                {tipster.avg_odds != null && Number(tipster.avg_odds) > 0 ? (
                  <div className="bg-[var(--card)] p-3">
                    <span className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{t('tipster.avg_odds')}</span>
                    <p className="font-display font-semibold text-base text-[var(--text)]">{Number(tipster.avg_odds).toFixed(2)}</p>
                  </div>
                ) : (
                  <div className="bg-[var(--card)] p-3 hidden xl:block" aria-hidden />
                )}
              </div>
              <TipsterTrustStrip
                className="mt-3"
                settledCount={(tipster.total_wins ?? 0) + (tipster.total_losses ?? 0)}
                avgOdds={tipster.avg_odds}
                avgRating={reviewSummary?.avg}
                reviewCount={reviewSummary?.total}
                reviews={reviewItems}
                ratingHistogram={ratingHistogram}
              />
              {isVipRosterUsername(tipster.username) ? null : (
                <p className="text-[10px] text-[var(--text-tertiary)] mt-2">
                  {t('tipster.commission_note_full')}{' '}
                  <Link href="/resources" className="underline hover:text-[var(--primary)]">{t('tipster.learn_more')}</Link>
                </p>
              )}
            </div>
          </div>
        </div>

        {isVipRosterUsername(tipster.username) ? null : (
          <EscrowTrustCallout
            className="section-ux-gutter mb-8"
            title={t('tipster.trust_callout_title')}
            body={t(isSubscriptionsEnabled() ? 'tipster.trust_callout_body' : 'tipster.trust_callout_body_free_vip')}
            linkLabel={t('home.how_it_works')}
          />
        )}

        <section id="tipster-picks" className="section-ux-gutter mb-12">
          {/* Active / Archive tabs */}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center mb-3">
            <SegmentedControl
              aria-label={t('tipster.active')}
              className="max-w-none sm:max-w-xs"
              options={[
                { value: 'active' as const, label: t('tipster.active') },
                { value: 'archive' as const, label: t('tipster.archive') },
              ]}
              value={couponFilter}
              onChange={setCouponTab}
            />
            <span className="text-sm text-[var(--text-muted)]">
              {couponFilter === 'active'
                ? isVipRosterUsername(tipster.username) && profile?.live_vip_locked
                  ? t('tipster.live_vip_subscribers_only_count')
                  : t('tipster.available', { n: String(filteredActive.length) })
                : t('tipster.settled', { n: String(profile?.archived_settled_count ?? filteredArchive.length) })}
            </span>
          </div>

          {/* Sport filter pills — only shown when tipster has multi-sport picks */}
          {availableSports.length > 1 && (
            <div className="flex flex-wrap gap-2 mb-5">
              <button
                type="button"
                onClick={() => setSportFilter('all')}
                className={`px-3 py-1.5 rounded-[var(--radius-xs)] text-xs font-semibold transition-colors ${
                  sportFilter === 'all'
                    ? 'bg-[var(--primary)] text-white'
                    : 'bg-[var(--fill-secondary)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {t('tipster.all_sports')}
              </button>
              {availableSports.map((s) => {
                const meta = SPORT_META[s];
                if (!meta) return null;
                return (
                  <button
                    type="button"
                    key={s}
                    onClick={() => setSportFilter(s)}
                    className={`px-3 py-1.5 rounded-[var(--radius-xs)] text-xs font-semibold transition-colors ${
                      sportFilter === s
                        ? 'bg-[var(--primary)] text-white'
                        : 'bg-[var(--fill-secondary)] text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>
          )}

          {couponFilter === 'active' && (
            <>
              {!filteredActive.length ? (
                <div className="space-y-2">
                  <p className="text-[var(--text-muted)]">
                    {sportFilter !== 'all'
                      ? t('tipster.no_active_picks_sport', { sport: SPORT_META[sportFilter]?.label ?? sportFilter })
                      : profile?.live_vip_locked
                        ? t('tipster.live_vip_subscribers_only')
                        : t('tipster.no_active_predictions')}
                  </p>
                  {profile?.live_vip_locked ? (
                    <a href="#subscription-packages" className="inline-block text-sm font-medium text-[var(--primary)] hover:underline">
                      {t('tipster.join_vip')}
                    </a>
                  ) : null}
                </div>
              ) : (
                <div className={PICK_CARDS_GRID}>
                  {filteredActive.map((a) => {
                    const isPurchased = purchasedIds.has(a.id);
                    const canPurchase =
                      a.price === 0 || (walletBalance !== null && walletBalance >= a.price);
                    const roster = isVipRosterUsername(tipster.username);
                    const revealed = viewerIsAdmin || a.picksRevealed === true;
                    const showLegs = revealed || !roster;
                    return (
                      <PickCard
                        key={a.id}
                        id={a.id}
                        title={a.title}
                        sport={a.sport}
                        totalPicks={a.totalPicks}
                        totalOdds={a.totalOdds}
                        price={a.price}
                        purchaseCount={a.purchaseCount}
                        picks={showLegs ? a.picks || [] : []}
                        tipster={a.tipster}
                        picksRevealed={revealed}
                        requiresSubscription={roster}
                        isPurchased={isPurchased || (roster && revealed)}
                        canPurchase={canPurchase && !roster}
                        onPurchase={() => purchase(a.id)}
                        purchasing={purchasing === a.id}
                        showUnveil={unveilCouponId === a.id}
                        onUnveilClose={() => setUnveilCouponId(null)}
                        createdAt={a.createdAt}
                        bookmakerKey={showLegs ? a.bookmakerKey : undefined}
                        bookingCode={showLegs ? a.bookingCode : undefined}
                        bookingCodeCopyCount={showLegs ? a.bookingCodeCopyCount ?? 0 : 0}
                        {...getPickCardSocialProps(a, {
                          onCountsChange: (id, counts) =>
                            patchProfileCoupons(setProfile, 'marketplace_coupons', id, counts),
                          loginRedirectPath: loginRedirectUrl(`/tipsters/${username}`),
                        })}
                      />
                    );
                  })}
                </div>
              )}
            </>
          )}

          {couponFilter === 'archive' && (
            <>
              {filteredArchive.length === 0 ? (
                <p className="text-[var(--text-muted)]">
                  {sportFilter !== 'all'
                    ? t('tipster.no_settled_picks_sport', { sport: SPORT_META[sportFilter]?.label ?? sportFilter })
                    : t('tipster.no_settled_picks')}
                </p>
              ) : (
                <div className={PICK_CARDS_GRID}>
                  {filteredArchive.map((a) => (
                    <PickCard
                      key={a.id}
                      id={a.id}
                      title={a.title}
                      sport={a.sport}
                      totalPicks={a.totalPicks}
                      totalOdds={a.totalOdds}
                      price={a.price}
                      purchaseCount={a.purchaseCount}
                      picks={a.picks || []}
                      tipster={a.tipster}
                      status={a.status}
                      result={a.result}
                      isPurchased={false}
                      canPurchase={false}
                      viewOnly
                      picksRevealed
                      requiresSubscription={isVipRosterUsername(tipster.username)}
                      onPurchase={() => {}}
                      createdAt={a.createdAt}
                      bookmakerKey={a.bookmakerKey}
                      bookingCode={a.bookingCode}
                      bookingCodeCopyCount={a.bookingCodeCopyCount ?? 0}
                      {...getPickCardSocialProps(a, {
                        onCountsChange: (id, counts) =>
                          patchProfileCoupons(setProfile, 'archived_coupons', id, counts),
                        loginRedirectPath: loginRedirectUrl(`/tipsters/${username}`),
                      })}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {isSubscriptionsEnabled() && subscriptionPackages.length > 0 && (
          <section id="subscription-packages" className="section-ux-gutter mb-10">
            <h2 className="text-lg font-semibold text-[var(--text)] mb-4">{t('tipster.subscription_packages')}</h2>
            <EscrowTrustCallout
              className="mb-4"
              title={t('subscriptions.trust_callout_title')}
              body={t('subscriptions.trust_callout_body')}
              linkLabel={t('subscriptions.marketplace_link_escrow')}
              linkHref="/guides/purchase-protection"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {subscriptionPackages.map((pkg) => {
                const isSubscribed = subscribedPackageIds.has(pkg.id);
                const needsTopUp = isAuthed && pkg.price > 0 && walletBalance !== null && walletBalance < pkg.price;
                return (
                  <div
                    key={pkg.id}
                    className="rounded-[var(--radius)] p-5 border border-[var(--separator)] bg-[var(--card)]"
                  >
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <h3 className="font-semibold text-[var(--text)]">{pkg.name}</h3>
                      <VipPackageChannelBadge channel={pkg.channel} />
                    </div>
                    <p className="text-lg font-semibold text-[var(--primary)] mb-2">
                      {format(Number(pkg.price), { showOriginal: true }).primary}
                      <span className="text-sm font-normal text-[var(--text-muted)]">/{pkg.durationDays}d</span>
                      {format(Number(pkg.price), { showOriginal: true }).original ? (
                        <span className="block text-xs font-normal text-[var(--text-muted)] mt-0.5">
                          {format(Number(pkg.price), { showOriginal: true }).original}
                        </span>
                      ) : null}
                    </p>
                    <VipPackageCadenceNote
                      className="text-xs text-[var(--text-muted)] mb-2 leading-snug"
                      channel={pkg.channel}
                      includedSlipsPerPeriod={pkg.includedSlipsPerPeriod}
                      durationDays={pkg.durationDays}
                    />
                    <p className="text-xs text-[var(--text-muted)] mb-3 leading-snug">
                      {t('subscriptions.period_end_split')}
                    </p>
                    {isSubscribed ? (
                      <span className="inline-flex px-3 py-1.5 rounded-[var(--radius)] bg-[var(--primary-light)] text-[var(--primary)] text-sm font-medium">{t('tipster.subscribed')}</span>
                    ) : (
                      <>
                        <Button
                          type="button"
                          onClick={() => handleSubscribe(pkg.id)}
                          disabled={subscribeLoading === pkg.id}
                          fullWidth
                        >
                          {subscribeLoading === pkg.id ? '...' : t('tipster.subscribe')}
                        </Button>
                        {needsTopUp && (
                          <p className="mt-2 text-xs text-[var(--text-muted)]">
                            {t('tipster.insufficient_balance')}
                          </p>
                        )}
                        {!isAuthed && (
                          <p className="mt-2 text-xs text-[var(--text-muted)]">
                            Log in to continue subscription checkout.
                          </p>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
        </div>
        </PullToRefresh>
      </main>
      <FollowPushNudge
        triggerToken={followPushTrigger}
        tipsterName={tipster.display_name || tipster.username}
      />
    </div>
  );
}
