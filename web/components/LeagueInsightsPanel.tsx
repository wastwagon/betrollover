'use client';

import { useCallback, useEffect, useState } from 'react';
import { getApiUrl } from '@/lib/site-config';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { useT } from '@/context/LanguageContext';

export interface LeagueInsightsData {
  leagueApiId: number;
  season: number;
  leagueName: string | null;
  country: string | null;
  standings: Array<{
    group: string | null;
    table: Array<{
      rank: number;
      teamName: string;
      teamLogo: string | null;
      points: number;
      played: number;
      win: number;
      draw: number;
      loss: number;
      goalsFor: number;
      goalsAgainst: number;
      goalsDiff: number | null;
    }>;
  }>;
  topScorers: Array<{
    rank: number;
    playerName: string;
    playerPhoto: string | null;
    teamName: string;
    goals: number | null;
    assists: number | null;
  }>;
  cachedAt: string;
  fromCache: boolean;
  error?: string;
}

type Tab = 'table' | 'scorers';

interface LeagueInsightsPanelProps {
  leagueApiId: number;
  season?: number | null;
  subtitle?: string;
  className?: string;
  /** `full` = always open, loads immediately (dedicated stats page). */
  layout?: 'accordion' | 'full';
  /** When `layout="full"` and no `leagueApiId`, shown inside the dashed placeholder. */
  selectionEmptyHint?: string;
}

export function LeagueInsightsPanel({
  leagueApiId,
  season,
  subtitle,
  className = '',
  layout = 'accordion',
  selectionEmptyHint,
}: LeagueInsightsPanelProps) {
  const t = useT();
  const isFull = layout === 'full';
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<Tab>('table');
  const [data, setData] = useState<LeagueInsightsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);

  const load = useCallback(async (opts?: { refresh?: boolean }) => {
    const token = localStorage.getItem('token');
    if (!token) {
      setLocalErr(t('league.sign_in_required'));
      return;
    }
    setLoading(true);
    setLocalErr(null);
    try {
      const params = new URLSearchParams();
      if (season != null && season > 1990) params.set('season', String(season));
      if (opts?.refresh) params.set('refresh', '1');
      const qs = params.toString();
      const r = await fetch(`${getApiUrl()}/fixtures/leagues/${leagueApiId}/insights${qs ? `?${qs}` : ''}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(getApiErrorMessage(j, t('league.load_failed_status', { status: String(r.status) })));
      }
      setData((await r.json()) as LeagueInsightsData);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : t('league.load_failed');
      setLocalErr(msg);
    } finally {
      setLoading(false);
    }
  }, [leagueApiId, season, t]);

  useEffect(() => {
    if (isFull) return;
    if (expanded && data == null && !loading && !localErr) {
      void load();
    }
  }, [isFull, expanded, data, loading, localErr, load]);

  useEffect(() => {
    if (!isFull || !leagueApiId) return;
    setData(null);
    setLocalErr(null);
    void load();
  }, [isFull, leagueApiId, season, load]);

  useEffect(() => {
    if (isFull) return;
    setData(null);
    setLocalErr(null);
  }, [isFull, leagueApiId, season]);

  const err = localErr || data?.error;
  const headline = data?.leagueName || subtitle || t('league.fallback_title');
  /** Shown in collapsed accordion so multiple panels on one page are not visually identical. */
  const collapsedLeagueHint = subtitle?.trim() || (leagueApiId ? t('league.fallback_id', { id: String(leagueApiId) }) : null);
  const panelOpen = isFull || expanded;

  if (isFull && !leagueApiId) {
    return (
      <div
        className={`rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)]/50 px-4 py-10 text-center text-sm text-[var(--text-muted)] ${className}`}
      >
        {selectionEmptyHint ||
          t('league.select_hint')}
      </div>
    );
  }

  return (
    <div className={`rounded-xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden ${className}`}>
      {!isFull && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full min-w-0 flex items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--primary-light)]/30 transition-colors"
        >
          <span className="flex flex-col items-start gap-0.5 min-w-0">
            <span className="flex items-center gap-2 min-w-0 w-full">
              <svg className="h-4 w-4 shrink-0 text-[var(--primary)]" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M4 20V10m6 10V4m6 16v-7m4 7H2" /></svg>
              <span className="truncate text-left">
                {collapsedLeagueHint ? (
                  <>
                    <span className="text-[var(--text)]">{collapsedLeagueHint}</span>
                    <span className="font-normal text-[var(--text-muted)]"> · {t('league.table_scorers_suffix')}</span>
                  </>
                ) : (
                  t('league.table_scorers_title')
                )}
              </span>
            </span>
            {expanded && (
              <span className="text-xs font-normal text-[var(--text-muted)] truncate pl-7 w-full text-left hidden sm:block">
                {headline}
                {data?.season ? ` (${data.season})` : ''}
              </span>
            )}
          </span>
          <svg className={`h-4 w-4 shrink-0 self-center text-[var(--text-muted)] transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
        </button>
      )}

      {isFull && (
        <div className="px-3 sm:px-4 py-3 border-b border-[var(--border)] bg-[var(--card)]/40 flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <svg className="h-5 w-5 shrink-0 text-[var(--primary)]" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M4 20V10m6 10V4m6 16v-7m4 7H2" /></svg>
            <div className="min-w-0">
              <h2 className="text-base sm:text-sm font-bold text-[var(--text)] truncate">{headline}</h2>
              {data?.season != null && (
                <p className="text-xs text-[var(--text-muted)]">{t('league.season', { season: String(data.season) })}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {panelOpen && (
        <div className={`${isFull ? 'px-3 sm:px-4 py-4' : 'border-t border-[var(--border)] px-3 pb-3 pt-2'}`}>
          {err && (
            <p className="text-xs text-[var(--accent)] mb-2">{err}</p>
          )}

          <div className="flex flex-wrap items-stretch gap-2 mb-3">
            {(['table', 'scorers'] as const).map((tb) => (
              <button
                key={tb}
                type="button"
                onClick={() => setTab(tb)}
                className={`rounded-xl font-semibold transition-colors touch-manipulation ${
                  isFull ? 'min-h-[44px] px-4 text-sm' : 'px-2.5 py-1 rounded-[var(--radius-xs)] text-xs'
                } ${
                  tab === tb
                    ? 'bg-[var(--primary)] text-white'
                    : 'bg-[var(--card)] text-[var(--text-muted)] border border-[var(--border)]'
                }`}
              >
                {tb === 'table' ? t('league.tab_table') : t('league.tab_scorers')}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setData(null);
                void load({ refresh: true });
              }}
              disabled={loading}
              className={`ml-auto font-medium text-[var(--primary)] hover:underline disabled:opacity-50 touch-manipulation ${
                isFull
                  ? 'min-h-[44px] min-w-[44px] px-3 inline-flex items-center justify-center rounded-[var(--radius-sm)] border border-[var(--primary)]/30 text-sm'
                  : 'text-xs'
              }`}
            >
              {loading ? t('league.loading') : t('league.refresh')}
            </button>
          </div>

          {loading && !data && (
            <div className="h-24 flex items-center justify-center text-sm text-[var(--text-muted)]">{t('league.loading')}</div>
          )}

          {data && tab === 'table' && (
            <div
              className={`overflow-auto rounded-lg border border-[var(--border)] touch-pan-x ${isFull ? 'max-h-[min(75vh,720px)] sm:max-h-[min(70vh,640px)]' : 'max-h-64'}`}
            >
              {data.standings.length === 0 ? (
                <p className="p-3 text-xs text-[var(--text-muted)]">{t('league.no_table_data')}</p>
              ) : (
                data.standings.map((g, gi) => (
                  <div key={gi}>
                    {g.group && (
                      <div className="sticky top-0 bg-[var(--card)] px-2 py-1.5 text-[10px] sm:text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)] border-b border-[var(--border)]">
                        {g.group}
                      </div>
                    )}
                    <table className="w-full text-xs sm:text-[11px] min-w-[280px]">
                      <thead>
                        <tr className="text-left text-[var(--text-muted)] border-b border-[var(--border)] bg-[var(--card)]">
                          <th className="px-2 py-2 sm:py-1.5 w-8">#</th>
                          <th className="px-2 py-2 sm:py-1.5">{t('league.col_team')}</th>
                          <th className="px-2 py-2 sm:py-1.5 w-8">{t('league.col_played')}</th>
                          <th className="px-2 py-2 sm:py-1.5 w-8">{t('league.col_gd')}</th>
                          <th className="px-2 py-2 sm:py-1.5 w-8">{t('league.col_pts')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.table.map((row) => (
                          <tr key={`${gi}-${row.rank}-${row.teamName}`} className="border-b border-[var(--border)]/60 last:border-0">
                            <td className="px-2 py-2 sm:py-1 text-[var(--text-muted)]">{row.rank}</td>
                            <td className="px-2 py-2 sm:py-1 font-medium text-[var(--text)] truncate max-w-[min(52vw,220px)] sm:max-w-[140px]">{row.teamName}</td>
                            <td className="px-2 py-2 sm:py-1 text-[var(--text-muted)]">{row.played}</td>
                            <td className="px-2 py-2 sm:py-1 text-[var(--text-muted)]">{row.goalsDiff ?? '—'}</td>
                            <td className="px-2 py-2 sm:py-1 font-semibold text-[var(--text)]">{row.points}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))
              )}
            </div>
          )}

          {data && tab === 'scorers' && (
            <div
              className={`overflow-auto rounded-lg border border-[var(--border)] touch-pan-x ${isFull ? 'max-h-[min(75vh,720px)] sm:max-h-[min(70vh,640px)]' : 'max-h-64'}`}
            >
              {data.topScorers.length === 0 ? (
                <p className="p-3 text-xs text-[var(--text-muted)]">{t('league.no_scorer_data')}</p>
              ) : (
                <table className="w-full text-xs sm:text-[11px] min-w-[260px]">
                  <thead>
                    <tr className="text-left text-[var(--text-muted)] border-b border-[var(--border)] bg-[var(--card)]">
                      <th className="px-2 py-2 sm:py-1.5 w-8">#</th>
                      <th className="px-2 py-2 sm:py-1.5">{t('league.col_player')}</th>
                      <th className="px-2 py-2 sm:py-1.5 hidden sm:table-cell">{t('league.col_team')}</th>
                      <th className="px-2 py-2 sm:py-1.5 w-10">{t('league.col_goals')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topScorers.map((row) => (
                      <tr key={`${row.rank}-${row.playerName}`} className="border-b border-[var(--border)]/60 last:border-0">
                        <td className="px-2 py-2 sm:py-1 text-[var(--text-muted)]">{row.rank}</td>
                        <td className="px-2 py-2 sm:py-1 font-medium text-[var(--text)] truncate max-w-[min(48vw,200px)] sm:max-w-[120px]">{row.playerName}</td>
                        <td className="px-2 py-2 sm:py-1 text-[var(--text-muted)] truncate max-w-[100px] hidden sm:table-cell">{row.teamName}</td>
                        <td className="px-2 py-2 sm:py-1 font-semibold">{row.goals ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {data?.fromCache === false && data && (
            <p className="mt-2 text-[10px] text-[var(--text-muted)]">{t('league.updated_live')}</p>
          )}
          {data?.fromCache === true && (
            <p className="mt-2 text-[10px] text-[var(--text-muted)]">{t('league.from_cache')}</p>
          )}
        </div>
      )}
    </div>
  );
}
