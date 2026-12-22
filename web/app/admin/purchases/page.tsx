'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { AdminHubTabs } from '@/components/admin/AdminHubTabs';
import { AdminPageHeader, AdminStatTile } from '@/components/admin/AdminPageHeader';

import { getApiUrl } from '@/lib/site-config';
import { Input } from '@/components/ui/Input';

interface Purchase {
  id: number;
  userId: number;
  accumulatorId: number;
  purchasePrice: number;
  purchasedAt: string;
  buyerDisplayName?: string | null;
  buyerUsername?: string | null;
  buyerEmail?: string | null;
  tipsterDisplayName?: string | null;
  tipsterUsername?: string | null;
  tipsterUserId?: number | null;
  pickTitle?: string | null;
}

function formatPerson(
  displayName: string | null | undefined,
  username: string | null | undefined,
  id: number,
  email?: string | null
) {
  const name = displayName?.trim() || username || `User #${id}`;
  const handle = username ? `@${username}` : null;
  const sub = [handle, email ? email : null].filter(Boolean).join(' · ');
  return { name, sub: sub || `#${id}` };
}

export default function AdminPurchasesPage() {
  const router = useRouter();
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [userIdFilter, setUserIdFilter] = useState('');
  const [accumulatorIdFilter, setAccumulatorIdFilter] = useState('');

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }
    setLoading(true);
    const params = new URLSearchParams({ page: page.toString(), limit: '50' });
    if (userIdFilter) params.append('userId', userIdFilter);
    if (accumulatorIdFilter) params.append('accumulatorId', accumulatorIdFilter);
    fetch(`${getApiUrl()}/admin/purchases?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : { items: [], total: 0, page: 1, limit: 50, totalPages: 1 }))
      .then((data) => {
        setPurchases(data.items || []);
        setTotalPages(data.totalPages || 1);
      })
      .catch(() => setPurchases([]))
      .finally(() => setLoading(false));
  }, [router, page, userIdFilter, accumulatorIdFilter]);

  /** Sum of prices on this page only (not full platform total). */
  const pageSubtotalGross = purchases.reduce((sum, p) => sum + Number(p.purchasePrice), 0);

  return (
    <div className="flex min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <AdminSidebar />
      <main className="admin-main-sibling section-ux-admin-main min-w-0">
        <AdminPageHeader title="Purchases" tagline="View all pick purchases across the platform." />
        <AdminHubTabs hub="finance" />

        <div className="mb-6 max-w-md">
          <AdminStatTile
            label="Gross subtotal (this page)"
            value={`GHS ${pageSubtotalGross.toFixed(2)}`}
            hint="Listed purchase prices only. Platform-wide gross is under Analytics. Buyer total spent counts wins only."
          />
        </div>

        <div className="mb-6 flex flex-col sm:flex-row flex-wrap gap-3 sm:gap-4">
          <div className="w-full sm:flex-1 sm:min-w-[160px]">
            <Input
              id="admin-purchases-user-id"
              type="number"
              placeholder="Filter by User ID"
              value={userIdFilter}
              onChange={(e) => {
                setUserIdFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by User ID"
            />
          </div>
          <div className="w-full sm:flex-1 sm:min-w-[180px]">
            <Input
              id="admin-purchases-accumulator-id"
              type="number"
              placeholder="Filter by Accumulator ID"
              value={accumulatorIdFilter}
              onChange={(e) => {
                setAccumulatorIdFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by Accumulator ID"
            />
          </div>
        </div>

        {loading && (
          <div className="flex items-center justify-center py-12">
            <div className="w-10 h-10 rounded-full border-4 border-[var(--primary)] border-t-transparent animate-spin" />
          </div>
        )}

        {!loading && (
          <div className="bg-[var(--card)] rounded-2xl shadow-sm border border-[var(--separator)] overflow-hidden">
            {purchases.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-[var(--text-muted)] text-lg">No purchases found</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-[var(--separator)]">
                    <thead className="bg-[var(--bg)]">
                      <tr>
                        <th className="px-4 py-4 text-left text-xs font-semibold text-[var(--text-tertiary)] uppercase tracking-wider">ID</th>
                        <th className="px-4 py-4 text-left text-xs font-semibold text-[var(--text-tertiary)] uppercase tracking-wider min-w-[10rem]">Buyer</th>
                        <th className="px-4 py-4 text-left text-xs font-semibold text-[var(--text-tertiary)] uppercase tracking-wider min-w-[10rem]">Tipster</th>
                        <th className="px-4 py-4 text-left text-xs font-semibold text-[var(--text-tertiary)] uppercase tracking-wider">Pick</th>
                        <th className="px-4 py-4 text-left text-xs font-semibold text-[var(--text-tertiary)] uppercase tracking-wider">Price</th>
                        <th className="px-4 py-4 text-left text-xs font-semibold text-[var(--text-tertiary)] uppercase tracking-wider">Date</th>
                      </tr>
                    </thead>
                    <tbody className="bg-[var(--card)] divide-y divide-[var(--separator)]">
                      {purchases.map((p) => {
                        const buyer = formatPerson(p.buyerDisplayName, p.buyerUsername, p.userId, p.buyerEmail);
                        const tipsterId = p.tipsterUserId ?? 0;
                        const tipster = tipsterId
                          ? formatPerson(p.tipsterDisplayName, p.tipsterUsername, tipsterId)
                          : { name: '—', sub: 'No pick link' };
                        return (
                        <tr key={p.id} className="hover:bg-[var(--fill-secondary)] transition-colors">
                          <td className="px-4 py-4 whitespace-nowrap text-sm font-medium text-[var(--text)]">{p.id}</td>
                          <td className="px-4 py-4 text-sm text-[var(--text)]">
                            <div className="font-medium">{buyer.name}</div>
                            <div className="text-xs text-[var(--text-tertiary)]">{buyer.sub}</div>
                          </td>
                          <td className="px-4 py-4 text-sm text-[var(--text)]">
                            <div className="font-medium">{tipster.name}</div>
                            <div className="text-xs text-[var(--text-tertiary)]">{tipster.sub}</div>
                          </td>
                          <td className="px-4 py-4 text-sm text-[var(--text)] max-w-[14rem]">
                            <div className="font-mono text-xs text-[var(--text-muted)]">#{p.accumulatorId}</div>
                            {p.pickTitle ? (
                              <div className="text-xs text-[var(--text-tertiary)] truncate" title={p.pickTitle}>
                                {p.pickTitle}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-4 whitespace-nowrap text-sm font-semibold text-green-600 dark:text-green-400">
                            GHS {Number(p.purchasePrice).toFixed(2)}
                          </td>
                          <td className="px-4 py-4 whitespace-nowrap text-sm text-[var(--text-muted)]">
                            {new Date(p.purchasedAt).toLocaleString()}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {totalPages > 1 && (
                  <div className="px-6 py-4 border-t border-[var(--separator)] flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page === 1}
                      className="w-full sm:w-auto px-4 py-2 rounded-sm bg-[var(--fill-secondary)] text-[var(--text-muted)] hover:bg-[var(--border)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors order-2 sm:order-1"
                    >
                      Previous
                    </button>
                    <span className="text-sm text-[var(--text-muted)] text-center order-1 sm:order-2">
                      Page {page} of {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page === totalPages}
                      className="w-full sm:w-auto px-4 py-2 rounded-sm bg-[var(--fill-secondary)] text-[var(--text-muted)] hover:bg-[var(--border)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors order-3"
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
