'use client';

import { useEffect, useState } from 'react';
import { getApiUrl } from '@/lib/site-config';

interface Metrics {
  enabled: boolean;
  windowDays: number;
  waitlist: { total: number; recent: number; byPrice: { priceGhs: number | null; count: number }[] };
  slipsPublished: number;
  slipViews: number;
  bookingCodeCopies: number;
  uniqueCopiers: number;
  returningCopiers: number;
  record: { username: string; displayName: string; settled: number; winRate: number; won: number; lost: number }[];
}

/** Free VIP trust → paid signals: waitlist, views, booking-code copies, returning users, desk record. */
export function AdminFreeVipMetricsPanel() {
  const [data, setData] = useState<Metrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch(`${getApiUrl()}/free-vip/admin/metrics?days=30`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setData((await r.json()) as Metrics);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, []);

  if (error) {
    return <p className="mb-6 text-xs text-red-600 dark:text-red-400">Free VIP metrics unavailable ({error}).</p>;
  }
  if (!data) return null;

  const stats: { label: string; value: string }[] = [
    { label: "Would pay (waitlist)", value: `${data.waitlist.total} (+${data.waitlist.recent})` },
    { label: 'Slips published', value: String(data.slipsPublished) },
    { label: 'Slip views', value: String(data.slipViews) },
    { label: 'Booking-code copies', value: `${data.bookingCodeCopies} by ${data.uniqueCopiers}` },
    { label: 'Returning copiers', value: String(data.returningCopiers) },
  ];

  return (
    <section className="mb-8 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">Free VIP · trust to paid signals</h2>
        <span className="text-xs text-gray-500 dark:text-gray-400">
          Last {data.windowDays} days · waitlist total is all-time (+ new in window)
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {stats.map((s) => (
          <div key={s.label}>
            <div className="text-lg font-semibold tabular-nums text-gray-900 dark:text-white">{s.value}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400">{s.label}</div>
          </div>
        ))}
      </div>
      {data.waitlist.byPrice.length > 0 ? (
        <p className="mt-3 text-xs text-gray-600 dark:text-gray-300">
          Price votes:{' '}
          {data.waitlist.byPrice
            .map((p) => `${p.priceGhs != null ? `GHS ${p.priceGhs}` : 'no price'} × ${p.count}`)
            .join(' · ')}
        </p>
      ) : null}
      {data.record.length > 0 ? (
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
          Record:{' '}
          {data.record
            .map((d) => `${d.displayName} ${d.winRate.toFixed(1)}% (${d.won}W / ${d.lost}L)`)
            .join(' · ')}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        Switch back to paid with FREE_VIP_ENABLED=false (API + web rebuild). Subscriptions return automatically.
      </p>
    </section>
  );
}
