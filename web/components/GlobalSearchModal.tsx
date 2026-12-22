'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getApiUrl } from '@/lib/site-config';
import { FREE_VIP_HREF, isFreeVipEnabled } from '@/lib/free-vip';
import { localizeHref } from '@/lib/locale-path';
import { useT } from '@/context/LanguageContext';
import { useCurrency } from '@/context/CurrencyContext';
import { displayPickHeading } from '@betrollover/shared-types';

interface SearchTipster {
  username: string;
  displayName: string;
  winRate?: number;
  roi?: number;
}

interface SearchPick {
  id: number;
  title: string;
  totalOdds?: number;
  price?: number;
  tipsterName?: string;
  searchBlob: string;
}

type SearchCache = {
  fetchedAt: number;
  tipsters: SearchTipster[];
  picks: SearchPick[];
};

let sessionCache: SearchCache | null = null;
const CACHE_TTL_MS = 120_000;

async function loadSearchIndex(): Promise<SearchCache> {
  if (sessionCache && Date.now() - sessionCache.fetchedAt < CACHE_TTL_MS) {
    return sessionCache;
  }
  const apiUrl = getApiUrl();
  const [tipstersRes, picksRes] = await Promise.all([
    fetch(`${apiUrl}/tipsters?limit=60`, { cache: 'no-store' }).catch(() => null),
    fetch(`${apiUrl}/accumulators/marketplace/public?limit=40&offset=0`, { cache: 'no-store' }).catch(() => null),
  ]);

  const tipsters: SearchTipster[] = [];
  if (tipstersRes?.ok) {
    const raw = await tipstersRes.json().catch(() => null);
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.tipsters) ? raw.tipsters : [];
    for (const item of list) {
      const username = typeof item?.username === 'string' ? item.username : '';
      if (!username) continue;
      tipsters.push({
        username,
        displayName:
          typeof item.display_name === 'string' && item.display_name
            ? item.display_name
            : typeof item.displayName === 'string' && item.displayName
              ? item.displayName
              : username,
        winRate: item.win_rate != null ? Number(item.win_rate) : item.winRate != null ? Number(item.winRate) : undefined,
        roi: item.roi != null ? Number(item.roi) : undefined,
      });
    }
  }

  const picks: SearchPick[] = [];
  if (picksRes?.ok) {
    const raw = await picksRes.json().catch(() => null);
    const list = Array.isArray(raw?.items) ? raw.items : Array.isArray(raw) ? raw : [];
    for (const item of list) {
      if (typeof item?.id !== 'number') continue;
      const storedTitle = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '';
      const titleLegs = Array.isArray(item.picks)
        ? item.picks.map((p: { matchDescription?: string; homeTeamName?: string; awayTeamName?: string; matchDate?: string }) => ({
            homeTeam: p.homeTeamName,
            awayTeam: p.awayTeamName,
            matchDescription: p.matchDescription,
            matchDate: p.matchDate,
          }))
        : [];
      const title = displayPickHeading(storedTitle, titleLegs, `Pick #${item.id}`);
      const tipsterName =
        typeof item.tipster?.displayName === 'string'
          ? item.tipster.displayName
          : typeof item.tipster?.username === 'string'
            ? `@${item.tipster.username}`
            : undefined;
      const legsText = Array.isArray(item.picks)
        ? item.picks
            .map((p: { matchDescription?: string; homeTeamName?: string; awayTeamName?: string; leagueLabel?: string }) =>
              [p.matchDescription, p.homeTeamName, p.awayTeamName, p.leagueLabel].filter(Boolean).join(' '),
            )
            .join(' ')
        : '';
      picks.push({
        id: item.id,
        title,
        totalOdds: item.totalOdds != null ? Number(item.totalOdds) : undefined,
        price: item.price != null ? Number(item.price) : undefined,
        tipsterName,
        searchBlob: `${title} ${storedTitle} ${tipsterName || ''} ${legsText}`.toLowerCase(),
      });
    }
  }

  sessionCache = { fetchedAt: Date.now(), tipsters, picks };
  return sessionCache;
}

export function GlobalSearchModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const { format } = useCurrency();
  const pathname = usePathname() || '/';
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SearchCache | null>(sessionCache);
  const freeVipOn = isFreeVipEnabled();

  useEffect(() => {
    if (!open) return;
    setQuery('');
    window.setTimeout(() => inputRef.current?.focus(), 20);
    setLoading(true);
    void loadSearchIndex()
      .then((index) => setData(index))
      .finally(() => setLoading(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();

  const matchedTipsters = useMemo(() => {
    if (!data) return [];
    if (!q) return data.tipsters.slice(0, 5);
    const cleaned = q.startsWith('@') ? q.slice(1) : q;
    return data.tipsters
      .filter(
        (tip) =>
          tip.username.toLowerCase().includes(cleaned) || tip.displayName.toLowerCase().includes(cleaned),
      )
      .slice(0, 6);
  }, [data, q]);

  const matchedPicks = useMemo(() => {
    if (!data) return [];
    if (!q) return data.picks.slice(0, 5);
    return data.picks.filter((p) => p.searchBlob.includes(q)).slice(0, 6);
  }, [data, q]);

  if (!open) return null;

  const quickLinks = [
    ...(freeVipOn ? [{ href: FREE_VIP_HREF, label: t('nav.free_vip') }] : []),
    { href: localizeHref('/rollover', pathname), label: t('nav.rollover') },
    { href: localizeHref('/marketplace', pathname), label: t('nav.marketplace') },
    { href: localizeHref('/leaderboard', pathname), label: t('nav.leaderboard') },
    { href: localizeHref('/track-record', pathname), label: t('footer.track_record') },
  ];

  const hasResults = matchedTipsters.length > 0 || matchedPicks.length > 0;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-start justify-center bg-black/50 p-3 pt-16 sm:p-6 sm:pt-20"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('search.open')}
        className="w-full max-w-xl overflow-hidden rounded-[var(--radius-lg)] border border-[var(--separator)] bg-[var(--card)] shadow-card-hover"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--separator)] px-4 py-3">
          <svg className="h-4 w-4 shrink-0 text-[var(--text-muted)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 110-15 7.5 7.5 0 010 15z" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search.placeholder')}
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('search.close')}
            className="min-h-[36px] rounded-[var(--radius-sm)] px-2.5 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--fill-secondary)] hover:text-[var(--text)]"
          >
            Esc
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-3 space-y-4">
          {!q && (
            <div>
              <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                {t('search.quick_links')}
              </p>
              <div className="flex flex-wrap gap-1.5 px-1">
                {quickLinks.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    className="inline-flex min-h-[36px] items-center rounded-[var(--radius-xs)] border border-[var(--separator)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]/50 transition-colors"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {loading && !data ? (
            <div className="space-y-2 p-2">
              <div className="h-10 rounded-xl bg-[var(--fill-secondary)] animate-pulse" />
              <div className="h-10 rounded-xl bg-[var(--fill-secondary)] animate-pulse" />
            </div>
          ) : !hasResults && q ? (
            <p className="py-8 text-center text-sm text-[var(--text-muted)]">{t('search.no_results')}</p>
          ) : (
            <>
              {matchedTipsters.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                    {t('search.tipsters')}
                  </p>
                  <div className="space-y-1">
                    {matchedTipsters.map((tip) => (
                      <Link
                        key={tip.username}
                        href={localizeHref(`/tipsters/${encodeURIComponent(tip.username)}`, pathname)}
                        onClick={onClose}
                        className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl px-3 py-2 hover:bg-[var(--fill-secondary)] transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--text)]">{tip.displayName}</p>
                          <p className="truncate text-xs text-[var(--text-muted)]">@{tip.username}</p>
                        </div>
                        {tip.winRate != null && Number.isFinite(tip.winRate) ? (
                          <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--primary)]">
                            {tip.winRate.toFixed(0)}% win
                          </span>
                        ) : null}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {matchedPicks.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                    {t('search.active_picks')}
                  </p>
                  <div className="space-y-1">
                    {matchedPicks.map((pick) => (
                      <Link
                        key={pick.id}
                        href={localizeHref(`/coupons/${pick.id}`, pathname)}
                        onClick={onClose}
                        className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl px-3 py-2 hover:bg-[var(--fill-secondary)] transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--text)]">{pick.title}</p>
                          {pick.tipsterName ? (
                            <p className="truncate text-xs text-[var(--text-muted)]">{pick.tipsterName}</p>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-xs font-semibold tabular-nums">
                          {pick.totalOdds ? (
                            <span className="text-[var(--primary)]">{pick.totalOdds.toFixed(2)}x</span>
                          ) : null}
                          <span className="rounded-sm bg-[var(--fill-secondary)] px-2 py-0.5 text-[var(--text)]">
                            {!pick.price || pick.price <= 0 ? t('common.free') : format(pick.price).primary}
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
