'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getApiUrl } from '@/lib/site-config';
import { useT } from '@/context/LanguageContext';

type Result = 'won' | 'lost';

interface DeskRecord {
  username: string;
  displayName: string;
  settled: number;
  won: number;
  lost: number;
  winRate: number;
  streak: { result: Result; count: number } | null;
  recent: Result[];
}

/** Free VIP trust strip: lead desk win rate, current streak and last results (newest on the left). */
export function FreeVipTrackRecord({ className = 'mb-5' }: { className?: string } = {}) {
  const t = useT();
  const [desk, setDesk] = useState<DeskRecord | null>(null);

  useEffect(() => {
    fetch(`${getApiUrl()}/free-vip/track-record`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: { desks?: DeskRecord[] } | null) => setDesk(payload?.desks?.[0] ?? null))
      .catch(() => setDesk(null));
  }, []);

  if (!desk) return null;

  const streakLabel =
    desk.streak?.result === 'won' && desk.streak.count >= 2
      ? t('free_vip.record_streak_won', { n: String(desk.streak.count) })
      : null;

  return (
    <div className={`${className} flex flex-col gap-2 rounded-2xl border border-[var(--separator)] bg-[var(--card)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between`}>
      <div className="min-w-0 text-sm text-[var(--text)]">
        <span className="font-semibold">{t('free_vip.record_title', { name: desk.displayName })}</span>{' '}
        <span className="text-[var(--text-muted)]">
          {t('free_vip.record_summary', {
            rate: desk.winRate.toFixed(1),
            won: String(desk.won),
            lost: String(desk.lost),
          })}
          {streakLabel ? ` · ${streakLabel}` : ''}
        </span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <div className="flex items-center gap-1" aria-label={t('free_vip.record_recent')}>
          {desk.recent.map((r, i) => (
            <span
              key={i}
              title={r === 'won' ? t('free_vip.record_won') : t('free_vip.record_lost')}
              className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                r === 'won'
                  ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                  : 'bg-[var(--destructive-light)] text-[var(--destructive)]'
              }`}
            >
              {r === 'won' ? 'W' : 'L'}
            </span>
          ))}
        </div>
        <Link
          href={`/tipsters/${desk.username}?tab=archive`}
          className="text-xs font-medium text-[var(--primary)] hover:underline"
        >
          {t('free_vip.record_archive')}
        </Link>
      </div>
    </div>
  );
}
