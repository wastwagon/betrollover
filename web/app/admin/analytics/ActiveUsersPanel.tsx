'use client';

import { useCallback, useEffect, useState } from 'react';
import { getApiUrl } from '@/lib/site-config';

type ActiveWindow = '5m' | '30m' | '1h' | '24h' | '7d' | '30d' | '90d';
type ActiveType = 'all' | 'members' | 'guests';

interface ActiveUserItem {
  kind: 'member' | 'guest';
  userId: number | null;
  username: string | null;
  displayName: string | null;
  email: string | null;
  role: string | null;
  avatar: string | null;
  joinedAt: string | null;
  guestId: string | null;
  lastSeen: string | null;
  firstSeen: string | null;
  pageViews: number;
  sessions: number;
  lastPage: string | null;
  country: string | null;
  deviceType: string | null;
  source: string | null;
  trackedActivity: boolean;
}

interface ActiveUsersResponse {
  counts: { members: number; guests: number; total: number };
  total: number;
  page: number;
  limit: number;
  items: ActiveUserItem[];
}

const WINDOWS: { value: ActiveWindow; label: string }[] = [
  { value: '5m', label: 'Now (5 min)' },
  { value: '30m', label: '30 min' },
  { value: '1h', label: '1 hour' },
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
];

const PAGE_SIZE = 50;
const LIVE_WINDOWS: ActiveWindow[] = ['5m', '30m', '1h'];

const SOURCE_LABELS: Record<string, string> = {
  telegram: 'Telegram',
  android_app: 'Android app',
  ios_app: 'iOS app',
  email: 'Email',
  organic: 'Organic',
  social: 'Social',
  referral: 'Referral',
  direct: 'Direct',
};

function timeAgo(iso: string | null): string {
  if (!iso) return '—';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function flagEmoji(country: string | null): string {
  if (!country || !/^[A-Z]{2}$/.test(country)) return '';
  return String.fromCodePoint(...[...country].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

export function ActiveUsersPanel({ initialWindow = '5m' }: { initialWindow?: ActiveWindow }) {
  const [windowKey, setWindowKey] = useState<ActiveWindow>(initialWindow);
  const [type, setType] = useState<ActiveType>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [includeAdmins, setIncludeAdmins] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ActiveUsersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  const load = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) return;
    const params = new URLSearchParams({
      window: windowKey,
      type,
      page: String(page),
      limit: String(PAGE_SIZE),
    });
    if (search) params.set('search', search);
    if (includeAdmins) params.set('includeAdmins', 'true');
    try {
      const res = await fetch(`${getApiUrl()}/admin/analytics/active-users?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      setData((await res.json()) as ActiveUsersResponse);
      setError(null);
      setUpdatedAt(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load active users');
    } finally {
      setLoading(false);
    }
  }, [windowKey, type, page, search, includeAdmins]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    if (!LIVE_WINDOWS.includes(windowKey)) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 30000);
    return () => clearInterval(id);
  }, [windowKey, load]);

  const counts = data?.counts ?? { members: 0, guests: 0, total: 0 };
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const typeTabs: { value: ActiveType; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: counts.total },
    { value: 'members', label: 'Members', count: counts.members },
    { value: 'guests', label: 'Guests', count: counts.guests },
  ];

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 p-4 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Active users</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              Signed-in members and guest devices seen in the selected window. A guest who signs in is counted once, as the member. Admin accounts (including yours) are hidden unless you tick Include admins; search-engine crawlers are excluded.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={windowKey}
              onChange={(e) => {
                setWindowKey(e.target.value as ActiveWindow);
                setPage(1);
              }}
              className="px-3 py-2 rounded-[var(--radius-sm)] border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white"
              aria-label="Time window"
            >
              {WINDOWS.map((w) => (
                <option key={w.value} value={w.value}>{w.label}</option>
              ))}
            </select>
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search username or email"
              className="w-full sm:w-56 px-3 py-2 rounded-[var(--radius-sm)] border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white"
            />
            <label className="inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
              <input
                type="checkbox"
                checked={includeAdmins}
                onChange={(e) => {
                  setIncludeAdmins(e.target.checked);
                  setPage(1);
                }}
              />
              Include admins
            </label>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {typeTabs.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => {
                setType(tab.value);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-sm text-sm font-semibold border transition-colors ${
                type === tab.value
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-emerald-500'
              }`}
            >
              {tab.label} <span className="opacity-80">({tab.count.toLocaleString()})</span>
            </button>
          ))}
          <span className="ml-auto text-xs text-gray-500 dark:text-gray-400">
            {LIVE_WINDOWS.includes(windowKey) ? 'Auto-refreshes every 30s · ' : ''}
            {updatedAt ? `Updated ${updatedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}
          </span>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
        {error ? (
          <p className="p-6 text-sm text-red-600">{error}</p>
        ) : loading && !data ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-8 h-8 rounded-full border-4 border-[var(--primary)] border-t-transparent animate-spin" />
          </div>
        ) : data && data.items.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500 dark:text-gray-400">
            Nobody matches these filters in this window.
          </p>
        ) : data ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-gray-500 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/30">
                  <th className="px-4 py-3 font-semibold">User</th>
                  <th className="px-4 py-3 font-semibold">Last seen</th>
                  <th className="px-4 py-3 font-semibold text-right">Pages</th>
                  <th className="px-4 py-3 font-semibold text-right">Visits</th>
                  <th className="px-4 py-3 font-semibold">Last page</th>
                  <th className="px-4 py-3 font-semibold">Where</th>
                  <th className="px-4 py-3 font-semibold">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {data.items.map((u, i) => (
                  <tr key={`${u.kind}-${u.userId ?? u.guestId ?? i}`} className="hover:bg-gray-50 dark:hover:bg-gray-700/40">
                    <td className="px-4 py-3">
                      {u.kind === 'member' ? (
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 shrink-0 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-xs font-bold overflow-hidden">
                            {u.avatar ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={u.avatar} alt="" className="w-full h-full object-cover" />
                            ) : (
                              (u.displayName || u.username || '?').charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900 dark:text-white truncate">
                              {u.displayName || u.username || `User #${u.userId}`}
                              {u.role && u.role !== 'user' && (
                                <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  u.role === 'admin'
                                    ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                                    : 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300'
                                }`}>
                                  {u.role}
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-gray-500 truncate">
                              @{u.username ?? u.userId}
                              {u.email ? ` · ${u.email}` : ''}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 shrink-0 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500 flex items-center justify-center text-xs font-bold">G</div>
                          <div>
                            <p className="font-medium text-gray-700 dark:text-gray-300">Guest</p>
                            <p className="text-xs text-gray-500 font-mono">device …{u.guestId ?? '—'}</p>
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="text-gray-900 dark:text-white">{timeAgo(u.lastSeen)}</span>
                      {!u.trackedActivity && (
                        <span className="block text-[10px] text-gray-500">login only</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{u.trackedActivity ? u.pageViews : '—'}</td>
                    <td className="px-4 py-3 text-right">{u.trackedActivity ? u.sessions : '—'}</td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-700 dark:text-gray-300 max-w-[200px] truncate">{u.lastPage ?? '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-gray-300">
                      {u.country ? `${flagEmoji(u.country)} ${u.country}` : '—'}
                      {u.deviceType ? <span className="text-xs text-gray-500"> · {u.deviceType}</span> : null}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-gray-300">
                      {u.source ? SOURCE_LABELS[u.source] ?? u.source : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {data && data.total > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-gray-200 dark:border-gray-700 text-sm">
            <span className="text-gray-500">
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, data.total)} of {data.total.toLocaleString()}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-[var(--radius-sm)] border border-gray-300 dark:border-gray-600 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-[var(--radius-sm)] border border-gray-300 dark:border-gray-600 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
