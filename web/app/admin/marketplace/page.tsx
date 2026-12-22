'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AdminSidebar } from '@/components/AdminSidebar';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { PickCard } from '@/components/PickCard';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { getApiUrl } from '@/lib/site-config';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { getPickCardSocialProps, mergeSocialCountsIntoList } from '@/lib/pick-card-social';
import { PICK_CARDS_GRID } from '@/lib/pick-card-layout';
import { loginRedirectUrl } from '@/lib/login-redirect-path';
import { buttonClassName } from '@/components/ui/Button';
import { useAppFeedback } from '@/components/feedback/AppFeedback';

interface Pick {
  id?: number;
  matchDescription?: string;
  prediction?: string;
  odds?: number;
}

interface Tipster {
  id: number;
  displayName: string;
  username: string;
  winRate: number;
  totalPicks: number;
  wonPicks: number;
  lostPicks: number;
  rank: number | null;
}

interface Accumulator {
  id: number;
  title: string;
  totalOdds: number;
  totalPicks: number;
  price: number;
  status?: string;
  result?: string;
  purchaseCount?: number;
  picks: Pick[];
  tipster?: Tipster | null;
  createdAt?: string;
  bookmakerKey?: string | null;
  bookingCode?: string | null;
  bookingCodeCopyCount?: number;
  picksRevealed?: boolean;
  requiresSubscription?: boolean;
  reactionCount?: number;
  hasReacted?: boolean;
  commentCount?: number;
}

interface MarketplaceTipster {
  username: string;
  displayName: string;
}

type PriceFilter = 'all' | 'free' | 'paid' | 'sold';

export default function AdminMarketplacePage() {
  const { notify, askConfirm } = useAppFeedback();
  const router = useRouter();
  const [picks, setPicks] = useState<Accumulator[]>([]);
  const [loading, setLoading] = useState(true);
  const [showPending, setShowPending] = useState(true);
  const [showNotStated, setShowNotStated] = useState(true);
  const [showSettled, setShowSettled] = useState(false);
  const [priceFilter, setPriceFilter] = useState<PriceFilter>('all');
  const [tipsterUsername, setTipsterUsername] = useState<string>('');
  const [tipsters, setTipsters] = useState<MarketplaceTipster[]>([]);
  const [fixing, setFixing] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [diagnostic, setDiagnostic] = useState<{
    activeListings?: number;
    ticketsTotal?: number;
    byResult?: { won: number; lost: number; pending: number; cancelled: number };
    purchasableAfterFilter?: number;
    reason?: string;
  } | null>(null);

  const loadMarketplace = useCallback(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }
    setLoading(true);
    const params = new URLSearchParams();
    params.set('showPending', String(showPending));
    params.set('showNotStated', String(showNotStated));
    params.set('showSettled', String(showSettled));
    if (priceFilter !== 'all') params.set('priceFilter', priceFilter);
    if (tipsterUsername) params.set('tipsterUsername', tipsterUsername);
    const url = `${getApiUrl()}/accumulators/marketplace?${params.toString()}`;
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : {}))
      .then((data: { items?: Accumulator[] } | Accumulator[]) => {
        const items = Array.isArray(data) ? data : (data?.items ?? []);
        setPicks(items);
      })
      .catch(() => setPicks([]))
      .finally(() => setLoading(false));
  }, [router, showPending, showNotStated, showSettled, priceFilter, tipsterUsername]);

  const loadTipsters = useCallback(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch(`${getApiUrl()}/admin/marketplace/tipsters`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setTipsters(Array.isArray(data) ? data : []))
      .catch(() => setTipsters([]));
  }, []);

  useEffect(() => {
    loadMarketplace();
  }, [loadMarketplace]);

  useEffect(() => {
    loadTipsters();
  }, [loadTipsters]);

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => picks.some((p) => p.id === id)));
  }, [picks]);

  const loadDiagnostic = () => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch(`${getApiUrl()}/admin/marketplace/diagnostic`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then(setDiagnostic)
      .catch(() => setDiagnostic(null));
  };

  const handleDeleteCoupon = async (id: number, title: string) => {
    if (!(await askConfirm(`Permanently delete pick "${title}"?\n\nThis will:\n• Refund any pending purchases\n• Remove from tipster stats (ROI, win rate, streak)\n• Cannot be undone`))) return;
    const token = localStorage.getItem('token');
    if (!token) return;
    setDeletingId(id);
    try {
      const res = await fetch(`${getApiUrl()}/admin/picks/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const msg = data.refundedCount
          ? `Pick deleted. ${data.refundedCount} purchase(s) refunded. Tipster stats recalculated.`
          : 'Pick deleted. Tipster stats recalculated.';
        notify.success(msg);
        loadMarketplace();
      } else {
        notify.error(getApiErrorMessage(data, 'Delete failed'));
      }
    } catch {
      notify.error('Delete failed');
    } finally {
      setDeletingId(null);
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllVisible = () => {
    setSelectedIds(picks.map((a) => a.id));
  };

  const clearSelection = () => setSelectedIds([]);

  const allVisibleSelected = picks.length > 0 && picks.every((a) => selectedIds.includes(a.id));

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const n = selectedIds.length;
    if (
      !(await askConfirm(`Permanently delete ${n} selected pick(s)?\n\nThis will:\n• Refund any pending purchases (per pick)\n• Remove from tipster stats (ROI, win rate, streak)\n• Cannot be undone\n\n(Max 50 per request.)`))
    )
      return;
    const token = localStorage.getItem('token');
    if (!token) return;
    setBulkDeleting(true);
    try {
      const res = await fetch(`${getApiUrl()}/admin/picks/bulk-delete`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ids: selectedIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const deleted = typeof data.deleted === 'number' ? data.deleted : 0;
        const refunded = typeof data.refundedBuyersTotal === 'number' ? data.refundedBuyersTotal : 0;
        const failed = Array.isArray(data.failed) ? data.failed : [];
        let msg = `Deleted ${deleted} pick(s).`;
        if (refunded > 0) msg += ` ${refunded} buyer refund group(s) processed.`;
        if (failed.length > 0) {
          msg += `\n\nFailed (${failed.length}): ${failed.map((f: { id: number; error: string }) => `#${f.id} ${f.error}`).join('; ')}`;
        }
        notify.success(msg);
        clearSelection();
        loadMarketplace();
      } else {
        notify.error(getApiErrorMessage(data, 'Bulk delete failed'));
      }
    } catch {
      notify.error('Bulk delete failed');
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleFixMarketplace = async () => {
    const token = localStorage.getItem('token');
    if (!token) return;
    setFixing(true);
    try {
      const res = await fetch(`${getApiUrl()}/admin/predictions/fix-marketplace`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        notify.success(`Fixed: ${data.titlesUpdated ?? 0} titles updated, ${data.duplicatesDeactivated ?? 0} duplicates deactivated.`);
        loadMarketplace();
      } else {
        notify.error(getApiErrorMessage(data, 'Fix failed'));
      }
    } catch {
      notify.error('Fix failed');
    } finally {
      setFixing(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <AdminSidebar />
      <main className="admin-main-sibling section-ux-admin-main min-w-0">
        <AdminPageHeader
          title="Marketplace"
          tagline={
            <>
              Same data as user marketplace. Review listings and fix duplicates.{' '}
              <Link href="/marketplace" className="text-[var(--primary)] font-semibold hover:underline">
                View as customer
              </Link>
            </>
          }
        />
        <div className="mb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6 p-4 rounded-2xl bg-[var(--accent)]/10 border border-[var(--accent)]/25">
            <span className="text-sm font-medium text-[var(--text)]">Show picks:</span>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showPending}
                onChange={(e) => setShowPending(e.target.checked)}
                className="w-4 h-4 rounded border-[var(--separator)] text-[var(--accent)] focus:ring-[var(--accent)]"
              />
              <span className="text-sm font-medium text-[var(--text)]">Pending</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showNotStated}
                onChange={(e) => setShowNotStated(e.target.checked)}
                className="w-4 h-4 rounded border-[var(--separator)] text-[var(--accent)] focus:ring-[var(--accent)]"
              />
              <span className="text-sm font-medium text-[var(--text)]">Not stated</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showSettled}
                onChange={(e) => setShowSettled(e.target.checked)}
                className="w-4 h-4 rounded border-[var(--separator)] text-[var(--accent)] focus:ring-[var(--accent)]"
              />
              <span className="text-sm font-medium text-[var(--text)]">Settled</span>
            </label>
            <span className="text-xs text-[var(--text-muted)]">
              Removed/deleted picks never shown. Settled hidden by default.
            </span>
          </div>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <label className="text-sm font-medium text-[var(--text-muted)] shrink-0">Price/Sales:</label>
            <select
              value={priceFilter}
              onChange={(e) => setPriceFilter(e.target.value as PriceFilter)}
              className="w-full sm:w-auto sm:min-w-[180px] rounded-sm border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">All listings</option>
              <option value="free">Free only</option>
              <option value="paid">Paid only</option>
              <option value="sold">Sold only (purchase count &gt; 0)</option>
            </select>
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300 shrink-0">Filter by tipster:</label>
            <select
              value={tipsterUsername}
              onChange={(e) => setTipsterUsername(e.target.value)}
              className="w-full sm:w-auto sm:min-w-[200px] rounded-sm border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">All tipsters</option>
              {tipsters.map((t) => (
                <option key={t.username} value={t.username}>
                  {t.displayName} (@{t.username})
                </option>
              ))}
            </select>
            {(tipsterUsername || priceFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setTipsterUsername('');
                  setPriceFilter('all');
                }}
                className="text-sm text-gray-600 dark:text-gray-400 hover:underline"
              >
                Clear filter
              </button>
            )}
          </div>
        </div>
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800/80 px-4 py-3">
            <span className="text-sm font-medium text-gray-800 dark:text-gray-200">Multi-select:</span>
            <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={() => (allVisibleSelected ? clearSelection() : selectAllVisible())}
                disabled={picks.length === 0 || loading}
                className="w-4 h-4 rounded border-gray-400 text-emerald-600 focus:ring-emerald-500"
              />
              Select visible ({picks.length})
            </label>
            <span className="text-sm text-gray-600 dark:text-gray-400">
              {selectedIds.length} selected
            </span>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={clearSelection}
                className="text-sm text-gray-600 dark:text-gray-400 hover:underline"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={handleBulkDelete}
              disabled={selectedIds.length === 0 || bulkDeleting}
              className="px-3 py-1.5 rounded-sm bg-[var(--destructive)] hover:opacity-90 text-white text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {bulkDeleting ? 'Deleting…' : `Delete selected (${selectedIds.length})`}
            </button>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button"
              onClick={handleFixMarketplace}
              disabled={fixing}
              className="px-4 py-2 rounded-sm bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium disabled:opacity-50"
            >
              {fixing ? 'Fixing...' : 'Fix duplicates & titles'}
            </button>
            <button type="button"
              onClick={loadDiagnostic}
              className={buttonClassName({ variant: 'secondary', size: 'sm' })}
            >
              Run diagnostic
            </button>
          </div>
        </div>

        {diagnostic && (
          <div className="mb-6 p-4 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <h3 className="font-semibold text-slate-900 dark:text-white mb-2">Marketplace diagnostic</h3>
            <pre className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
              {JSON.stringify(diagnostic, null, 2)}
            </pre>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              {diagnostic.reason === 'All picks settled (matches finished)'
                ? 'Matches have finished. Generate new predictions for upcoming fixtures.'
                : diagnostic.reason === 'All pending picks have fixtures that already started'
                  ? 'All pending picks contain matches that have already kicked off.'
                  : diagnostic.reason}
            </p>
          </div>
        )}

        {loading && <LoadingSkeleton count={8} variant="cards" />}
        {!loading && picks.length === 0 && (
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-700 p-12 text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
              <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
              </svg>
            </div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">No picks on marketplace</h3>
            <p className="text-gray-600 dark:text-gray-400">
              {tipsterUsername
                ? 'No picks for this tipster with the selected filters.'
                : 'No picks match the selected filters (Pending / Not stated / Settled).'}
            </p>
          </div>
        )}
        {!loading && picks.length > 0 && (
          <div className={PICK_CARDS_GRID}>
            {picks.map((a) => (
              <div key={a.id} className="relative">
                <label
                  className="absolute top-2 left-2 z-20 flex items-center justify-center w-8 h-8 rounded-lg bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-600 shadow cursor-pointer"
                  title="Select for bulk delete"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(a.id)}
                    onChange={() => toggleSelect(a.id)}
                    className="w-4 h-4 rounded border-gray-400 text-emerald-600 focus:ring-emerald-500"
                  />
                </label>
                <PickCard
                  id={a.id}
                  title={a.title}
                  totalPicks={a.totalPicks}
                  totalOdds={a.totalOdds}
                  price={a.price}
                  status={a.status}
                  result={a.result}
                  picks={a.picks || []}
                  purchaseCount={a.purchaseCount}
                  tipster={a.tipster}
                  isPurchased={false}
                  canPurchase={false}
                  viewOnly
                  picksRevealed={a.picksRevealed === true}
                  requiresSubscription={a.requiresSubscription === true}
                  onPurchase={() => {}}
                  purchasing={false}
                  className="opacity-95"
                  createdAt={a.createdAt}
                  bookmakerKey={a.bookmakerKey}
                  bookingCode={a.bookingCode}
                  bookingCodeCopyCount={a.bookingCodeCopyCount ?? 0}
                  {...getPickCardSocialProps(a, {
                    onCountsChange: (id, counts) =>
                      setPicks((prev) => mergeSocialCountsIntoList(prev, id, counts)),
                    loginRedirectPath: loginRedirectUrl('/admin/marketplace'),
                  })}
                />
                <button type="button"
                  onClick={() => handleDeleteCoupon(a.id, a.title)}
                  disabled={deletingId === a.id || bulkDeleting}
                  className="absolute top-2 right-2 px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--destructive)] hover:opacity-90 text-white text-xs font-medium disabled:opacity-50 z-10 shadow"
                  title="Delete pick (refunds pending purchases, recalculates tipster stats)"
                >
                  {deletingId === a.id ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
