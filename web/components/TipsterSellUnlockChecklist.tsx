'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useT } from '@/context/LanguageContext';
import { getApiUrl } from '@/lib/site-config';
import {
  fetchSellingThresholds,
  type SellingThresholds,
  SELLING_THRESHOLDS_FALLBACK,
} from '@/lib/selling-thresholds';

type TipsterStats = {
  totalPicks: number;
  wonPicks: number;
  lostPicks: number;
  winRate: number;
  roi: number;
};

type TipsterSellUnlockChecklistProps = {
  className?: string;
  compact?: boolean;
};

/**
 * Progress toward paid marketplace unlock (min ROI + min win rate).
 */
export function TipsterSellUnlockChecklist({
  className = '',
  compact = false,
}: TipsterSellUnlockChecklistProps) {
  const t = useT();
  const [stats, setStats] = useState<TipsterStats | null>(null);
  const [thresholds, setThresholds] = useState<SellingThresholds>(SELLING_THRESHOLDS_FALLBACK);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    let cancelled = false;
    Promise.all([
      fetch(`${getApiUrl()}/tipster/stats`, { headers: { Authorization: `Bearer ${token}` } }).then((r) =>
        r.ok ? r.json() : null,
      ),
      fetchSellingThresholds(),
    ])
      .then(([s, th]) => {
        if (cancelled) return;
        if (s && typeof s === 'object') {
          setStats({
            totalPicks: Number(s.totalPicks) || 0,
            wonPicks: Number(s.wonPicks) || 0,
            lostPicks: Number(s.lostPicks) || 0,
            winRate: Number(s.winRate) || 0,
            roi: Number(s.roi) || 0,
          });
        }
        setThresholds(th);
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!ready || !stats) return null;

  const settled = stats.wonPicks + stats.lostPicks;
  const hasRecord = settled > 0;
  const roiOk = hasRecord && stats.roi >= thresholds.minimumROI;
  const wrOk = hasRecord && stats.winRate >= thresholds.minimumWinRate;
  const canSell = roiOk && wrOk;

  const steps = [
    {
      id: 'record',
      done: hasRecord,
      label: t('seller_checklist.step_settle', { n: String(Math.max(settled, 0)) }),
    },
    {
      id: 'roi',
      done: roiOk,
      label: t('seller_checklist.step_roi', {
        current: hasRecord ? stats.roi.toFixed(1) : '—',
        min: String(thresholds.minimumROI),
      }),
    },
    {
      id: 'wr',
      done: wrOk,
      label: t('seller_checklist.step_wr', {
        current: hasRecord ? stats.winRate.toFixed(1) : '—',
        min: String(thresholds.minimumWinRate),
      }),
    },
  ];

  if (canSell) {
    return null;
  }

  return (
    <details
      className={`group rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent)]/10 ${compact ? 'px-3 py-2.5' : 'px-4 py-3'} min-w-0 ${className}`}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 select-none [&::-webkit-details-marker]:hidden">
        <span className="text-xs font-semibold text-[var(--accent)]">
          {t('seller_checklist.title_build')}
        </span>
        <span className="flex items-center gap-3 text-xs font-semibold">
          <span className="text-[var(--text-muted)] group-open:hidden">View progress ▾</span>
          <span className="hidden text-[var(--text-muted)] group-open:inline">Hide ▴</span>
          <Link href="/create-pick" className="text-[var(--accent)] hover:underline">
            {t('dashboard.create_free_pick')} →
          </Link>
        </span>
      </summary>
      <ul className="mt-3 space-y-1.5 border-t border-[var(--accent)]/20 pt-2.5">
        {steps.map((s) => (
          <li key={s.id} className="flex items-start gap-2 text-xs text-[var(--text)]">
            <span
              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                s.done
                  ? 'bg-[var(--primary)] text-white'
                  : 'bg-[var(--card)] border border-[var(--separator)] text-[var(--text-muted)]'
              }`}
              aria-hidden
            >
              {s.done ? '✓' : ''}
            </span>
            <span className={s.done ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'}>{s.label}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
