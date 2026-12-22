'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { getApiUrl } from '@/lib/site-config';
import { buttonClassName } from '@/components/ui/Button';
import { fieldControlClassName } from '@/components/ui/Input';

const API_URL = getApiUrl();
const PAGE = 100;

interface AuditEntry {
  id: number;
  adminId: number;
  adminUsername: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

const CATEGORIES: { id: string; label: string }[] = [
  { id: '', label: 'All activity' },
  { id: 'money', label: 'Money & wallets' },
  { id: 'settlement', label: 'Settlement & picks' },
  { id: 'settings', label: 'Platform settings' },
  { id: 'users', label: 'Users & tipsters' },
  { id: 'community', label: 'Community' },
  { id: 'content', label: 'Content & marketing' },
];

const TONE: Record<string, string> = {
  money: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  settlement: 'bg-[var(--primary-light)] text-[var(--primary)]',
  settings: 'bg-amber-500/12 text-amber-600 dark:text-amber-400',
  users: 'bg-sky-500/12 text-sky-600 dark:text-sky-400',
  danger: 'bg-[var(--destructive)]/12 text-[var(--destructive)]',
  other: 'bg-[var(--fill-secondary)] text-[var(--text-muted)]',
};

function toneFor(action: string) {
  if (/deleted|removed|impersonat|reset|revoked|migrations|freeze|restricted/.test(action)) return TONE.danger;
  if (/^(wallet|deposit|withdrawal|escrow|subscription|marketplace|prediction_price)/.test(action)) return TONE.money;
  if (/^(settlement|fixture_manual|sport_event_manual|pick|rollover)/.test(action)) return TONE.settlement;
  if (/^(settings|ai_package)/.test(action)) return TONE.settings;
  if (/^(user|tipster)/.test(action)) return TONE.users;
  return TONE.other;
}

function humanize(action: string) {
  const s = action.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** One-line summary of the most useful detail fields. */
function summary(e: AuditEntry): string {
  const d = e.details ?? {};
  const body = (d.body ?? d) as Record<string, unknown>;
  const parts: string[] = [];
  for (const k of ['amount', 'status', 'type', 'reason', 'freeze', 'homeScore', 'awayScore', 'price', 'rate', 'value', 'role']) {
    const v = body?.[k];
    if (v != null && v !== '' && typeof v !== 'object') parts.push(`${k}: ${String(v)}`);
  }
  if (!parts.length) {
    for (const [k, v] of Object.entries(body ?? {})) {
      if (['params', 'ip', 'result'].includes(k) || v == null || typeof v === 'object') continue;
      parts.push(`${k}: ${String(v)}`);
      if (parts.length >= 3) break;
    }
  }
  return parts.join(' · ');
}

export default function AdminAuditLogPage() {
  const router = useRouter();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [category, setCategory] = useState('');
  const [targetId, setTargetId] = useState('');
  const [appliedTarget, setAppliedTarget] = useState('');
  const [expanded, setExpanded] = useState<number | null>(null);
  const [error, setError] = useState('');

  const fetchPage = useCallback(
    async (beforeId?: number): Promise<AuditEntry[] | null> => {
      const token = localStorage.getItem('token');
      if (!token) {
        router.push('/login');
        return null;
      }
      const params = new URLSearchParams({ limit: String(PAGE) });
      if (category) params.set('category', category);
      if (appliedTarget) params.set('targetId', appliedTarget);
      if (beforeId) params.set('beforeId', String(beforeId));
      const r = await fetch(`${API_URL}/admin/audit-log?${params}`, { headers: { Authorization: `Bearer ${token}` } });
      if (r.status === 401) {
        router.push('/login');
        return null;
      }
      if (!r.ok) throw new Error(`Could not load the audit log (${r.status})`);
      const data = await r.json();
      return Array.isArray(data) ? data : [];
    },
    [category, appliedTarget, router],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await fetchPage();
      if (rows) {
        setEntries(rows);
        setHasMore(rows.length >= PAGE);
      }
    } catch (e) {
      setEntries([]);
      setError(e instanceof Error ? e.message : 'Could not load the audit log');
    }
    setLoading(false);
  }, [fetchPage]);

  const loadMore = async () => {
    const last = entries[entries.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const rows = await fetchPage(last.id);
      if (rows) {
        setEntries((prev) => [...prev, ...rows]);
        setHasMore(rows.length >= PAGE);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load more entries');
    }
    setLoadingMore(false);
  };

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <AdminSidebar />
      <main className="admin-main-sibling section-ux-admin-main-audit min-w-0">
        <div className="section-ux-cap-5xl">
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text)] mb-2">Audit log</h1>
          <p className="text-sm text-[var(--text-muted)] mb-6">
            Every wallet adjustment, deposit and escrow change, manual settlement, settings change, impersonation and moderation action — who did it, when, and with what values. Secrets are redacted.
          </p>

          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={fieldControlClassName(undefined, 'w-full sm:w-56')}
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
            <form
              className="flex gap-2 w-full sm:w-auto"
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedTarget(targetId.trim());
              }}
            >
              <input
                aria-label="Target ID"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                placeholder="Target ID (user, deposit, fixture…)"
                className={fieldControlClassName(undefined, 'flex-1 sm:w-64')}
              />
              <button type="submit" className={buttonClassName({ variant: 'secondary', size: 'sm' })}>Filter</button>
            </form>
            <button type="button" onClick={() => void load()} className={buttonClassName({ variant: 'ghost', size: 'sm', className: 'sm:ml-auto' })}>
              Refresh
            </button>
          </div>

          {error && <p className="mb-4 text-sm text-[var(--destructive)]">{error}</p>}

          {loading ? (
            <p className="text-sm text-[var(--text-muted)]">Loading…</p>
          ) : entries.length === 0 ? (
            <div className="rounded-[var(--radius-lg)] border border-[var(--separator)] bg-[var(--card)] py-12 text-center text-sm text-[var(--text-muted)]">
              No audit entries match these filters.
            </div>
          ) : (
            <div className="rounded-[var(--radius-lg)] border border-[var(--separator)] bg-[var(--card)] divide-y divide-[var(--separator)]">
              {entries.map((e) => {
                const open = expanded === e.id;
                const line = summary(e);
                return (
                  <div key={e.id}>
                    <button
                      type="button"
                      onClick={() => setExpanded(open ? null : e.id)}
                      aria-expanded={open}
                      className="w-full text-left px-4 py-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4 hover:bg-[var(--fill-secondary)] transition-colors"
                    >
                      <span className="text-xs text-[var(--text-tertiary)] tabular-nums whitespace-nowrap sm:w-40 shrink-0">
                        {new Date(e.createdAt).toLocaleString()}
                      </span>
                      <span className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                        <span className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-[var(--radius-xs)] ${toneFor(e.action)}`}>
                          {humanize(e.action)}
                        </span>
                        <span className="text-sm text-[var(--text)]">
                          {e.targetType}
                          {e.targetId ? <span className="text-[var(--text-muted)]"> #{e.targetId}</span> : null}
                        </span>
                        {line && <span className="text-xs text-[var(--text-muted)] truncate max-w-full">{line}</span>}
                      </span>
                      <span className="text-xs font-medium text-[var(--text-muted)] whitespace-nowrap">
                        by {e.adminUsername ?? `admin #${e.adminId}`}
                      </span>
                    </button>
                    {open && (
                      <pre className="mx-4 mb-3 overflow-x-auto rounded-[var(--radius-sm)] bg-[var(--fill-secondary)] p-3 text-xs text-[var(--text)]">
                        {JSON.stringify(e.details ?? {}, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {hasMore && !loading && (
            <div className="mt-4 text-center">
              <button type="button" onClick={loadMore} disabled={loadingMore} className={buttonClassName({ variant: 'ghost', size: 'sm' })}>
                {loadingMore ? 'Loading…' : 'Load older'}
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
