'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { AdminSidebar } from '@/components/AdminSidebar';
import { AdminHubTabs } from '@/components/admin/AdminHubTabs';
import { getApiUrl } from '@/lib/site-config';
import { buttonClassName } from '@/components/ui/Button';
import { Input, Field, fieldControlClassName } from '@/components/ui/Input';
import { useAppFeedback } from '@/components/feedback/AppFeedback';

function api(path: string) {
  return `${getApiUrl()}/chat${path.startsWith('/') ? path : `/${path}`}`;
}

function authHeaders() {
  const token = typeof window === 'undefined' ? null : localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

/** Fetch an admin chat endpoint; throws with the API's message on failure. */
async function call<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(api(path), { ...init, headers: authHeaders() });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = Array.isArray(body?.message) ? body.message[0] : body?.message;
    throw new Error(msg || `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

type Tab = 'overview' | 'live' | 'flagged' | 'bans' | 'rooms';

interface Overview {
  totalOnline: number;
  membersOnline: number;
  tipstersOnline: number;
  messagesToday: number;
  chattersToday: number;
  flaggedOpen: number;
  reportsToday: number;
  activeBans: number;
}

interface FlaggedMessage {
  id: number;
  content: string;
  flagged_count: number;
  report_count: number;
  created_at: string;
  user_id: number;
  username: string;
  chat_warnings: number;
  room_name: string;
}

interface Ban {
  id: number;
  ban_type: string;
  reason: string;
  expires_at: string | null;
  created_at: string;
  user_id: number;
  username: string;
  chat_warnings: number;
}

interface Room {
  id: number;
  slug: string;
  name: string;
  description: string;
  icon: string;
  isActive: boolean;
  sortOrder: number;
  todayMessages?: number;
  activeInRoom?: number;
  pinnedMessage?: { id: number; content: string; username: string } | null;
}

interface LiveMessage {
  id: number;
  content: string;
  createdAt: string;
  isFlagged: boolean;
  flaggedCount: number;
  isDeleted: boolean;
  userId: number;
  username: string;
  role: string;
  chatWarnings: number;
}

const LIVE_REFRESH_MS = 15000;

const chip = 'inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded-[var(--radius-xs)]';
const chipTone = {
  danger: `${chip} bg-[var(--destructive)]/12 text-[var(--destructive)]`,
  warn: `${chip} bg-amber-500/12 text-amber-600 dark:text-amber-400`,
  ok: `${chip} bg-emerald-500/12 text-emerald-600 dark:text-emerald-400`,
  muted: `${chip} bg-[var(--fill-secondary)] text-[var(--text-muted)]`,
  primary: `${chip} bg-[var(--primary-light)] text-[var(--primary)]`,
};

function timeAgo(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

function StatCard({ label, value, hint, tone }: { label: string; value: number | string; hint?: string; tone?: 'live' | 'alert' }) {
  return (
    <div className="bg-[var(--card)] border border-[var(--separator)] rounded-[var(--radius-lg)] p-4 min-w-0">
      <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
        {tone === 'live' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />}
        {label}
      </div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone === 'alert' && Number(value) > 0 ? 'text-[var(--destructive)]' : 'text-[var(--text)]'}`}>
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-[var(--text-tertiary)]">{hint}</div>}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-center py-12 bg-[var(--card)] border border-[var(--separator)] rounded-[var(--radius-lg)] text-sm text-[var(--text-muted)]">
      {children}
    </div>
  );
}

export default function AdminChatPage() {
  const { notify, askConfirm } = useAppFeedback();
  const [tab, setTab] = useState<Tab>('overview');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [flagged, setFlagged] = useState<FlaggedMessage[]>([]);
  const [bans, setBans] = useState<Ban[]>([]);
  const [bansTotal, setBansTotal] = useState(0);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [liveRoom, setLiveRoom] = useState('general');
  const [liveMessages, setLiveMessages] = useState<LiveMessage[]>([]);
  const [livePinnedId, setLivePinnedId] = useState<number | null>(null);
  const [liveHasMore, setLiveHasMore] = useState(false);
  const [liveLoadingOlder, setLiveLoadingOlder] = useState(false);
  const liveRoomRef = useRef(liveRoom);
  liveRoomRef.current = liveRoom;

  const [banModal, setBanModal] = useState<{ user: string; locked: boolean } | null>(null);
  const [banType, setBanType] = useState<'mute' | 'ban'>('mute');
  const [banDuration, setBanDuration] = useState('60');
  const [banReason, setBanReason] = useState('');

  const [editRoom, setEditRoom] = useState<Room | null>(null);

  const fail = useCallback((e: unknown) => notify.error(e instanceof Error ? e.message : 'Something went wrong'), [notify]);

  const loadOverview = useCallback(async () => {
    try {
      const [o, r] = await Promise.all([call<Overview>('/admin/overview'), call<Room[]>('/admin/rooms')]);
      setOverview(o);
      setRooms(Array.isArray(r) ? r : []);
    } catch (e) {
      fail(e);
    }
  }, [fail]);

  const loadFlagged = useCallback(async () => {
    try {
      const data = await call<{ data: FlaggedMessage[] }>('/admin/flagged');
      setFlagged(Array.isArray(data?.data) ? data.data : []);
    } catch (e) {
      setFlagged([]);
      fail(e);
    }
  }, [fail]);

  const loadBans = useCallback(async () => {
    try {
      const data = await call<{ data: Ban[]; total: number }>('/admin/bans');
      setBans(Array.isArray(data?.data) ? data.data : []);
      setBansTotal(data?.total ?? 0);
    } catch (e) {
      setBans([]);
      fail(e);
    }
  }, [fail]);

  const loadRooms = useCallback(async () => {
    try {
      const data = await call<Room[]>('/admin/rooms');
      setRooms(Array.isArray(data) ? data : []);
    } catch (e) {
      setRooms([]);
      fail(e);
    }
  }, [fail]);

  const loadLive = useCallback(
    async (silent = false) => {
      const slug = liveRoomRef.current;
      try {
        const data = await call<{ room: { pinnedMessageId: number | null }; messages: LiveMessage[] }>(
          `/admin/rooms/${encodeURIComponent(slug)}/messages`,
        );
        if (liveRoomRef.current !== slug) return;
        setLiveMessages(data.messages);
        setLivePinnedId(data.room.pinnedMessageId);
        setLiveHasMore(data.messages.length >= 50);
      } catch (e) {
        if (!silent) fail(e);
      }
    },
    [fail],
  );

  const loadOlderLive = async () => {
    const oldest = liveMessages[liveMessages.length - 1];
    if (!oldest) return;
    setLiveLoadingOlder(true);
    try {
      const data = await call<{ messages: LiveMessage[] }>(
        `/admin/rooms/${encodeURIComponent(liveRoom)}/messages?before_id=${oldest.id}`,
      );
      setLiveMessages((prev) => [...prev, ...data.messages]);
      setLiveHasMore(data.messages.length >= 50);
    } catch (e) {
      fail(e);
    }
    setLiveLoadingOlder(false);
  };

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      if (tab === 'overview') await loadOverview();
      if (tab === 'flagged') await loadFlagged();
      if (tab === 'bans') await loadBans();
      if (tab === 'rooms') await loadRooms();
      if (tab === 'live') {
        if (!rooms.length) await loadRooms();
        await loadLive();
      }
      if (!cancelled) setLoading(false);
    };
    void run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, liveRoom]);

  useEffect(() => {
    if (tab !== 'live') return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadLive(true);
    }, LIVE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [tab, loadLive]);

  const refreshCurrent = () => {
    if (tab === 'overview') void loadOverview();
    if (tab === 'flagged') void loadFlagged();
    if (tab === 'bans') void loadBans();
    if (tab === 'rooms') void loadRooms();
    if (tab === 'live') void loadLive();
  };

  const deleteMessage = async (id: number) => {
    if (!(await askConfirm('Delete this message? It disappears for everyone.'))) return;
    try {
      await call(`/admin/messages/${id}`, { method: 'DELETE', body: JSON.stringify({ reason: 'Admin moderation' }) });
      setFlagged((prev) => prev.filter((m) => m.id !== id));
      setLiveMessages((prev) => prev.map((m) => (m.id === id ? { ...m, isDeleted: true } : m)));
      if (livePinnedId === id) setLivePinnedId(null);
      notify.success('Message deleted');
    } catch (e) {
      fail(e);
    }
  };

  const dismissFlag = async (id: number) => {
    try {
      await call(`/admin/messages/${id}/dismiss`, { method: 'POST' });
      setFlagged((prev) => prev.filter((m) => m.id !== id));
      notify.success('Reports dismissed — message kept');
    } catch (e) {
      fail(e);
    }
  };

  const pinMessage = async (id: number) => {
    try {
      await call(`/admin/rooms/${encodeURIComponent(liveRoom)}/pin/${id}`, { method: 'POST' });
      setLivePinnedId(id);
      notify.success('Pinned to the top of the room');
    } catch (e) {
      fail(e);
    }
  };

  const unpin = async (slug: string) => {
    try {
      await call(`/admin/rooms/${encodeURIComponent(slug)}/pin`, { method: 'DELETE' });
      if (slug === liveRoom) setLivePinnedId(null);
      setRooms((prev) => prev.map((r) => (r.slug === slug ? { ...r, pinnedMessage: null } : r)));
      notify.success('Unpinned');
    } catch (e) {
      fail(e);
    }
  };

  const openBanModal = (user = '') => {
    setBanModal({ user, locked: Boolean(user) });
    setBanType('mute');
    setBanDuration('60');
    setBanReason('');
  };

  const submitBan = async () => {
    if (!banModal || busy) return;
    if (!banModal.user.trim()) {
      notify.error('Enter a username or user ID');
      return;
    }
    setBusy(true);
    try {
      const result = await call<{ username: string }>('/admin/bans', {
        method: 'POST',
        body: JSON.stringify({
          user: banModal.user.trim(),
          type: banType,
          duration: banDuration === 'permanent' ? null : parseInt(banDuration, 10),
          reason: banReason || 'Admin moderation',
        }),
      });
      setBanModal(null);
      notify.success(`${result.username} ${banType === 'mute' ? 'muted' : 'banned'}`);
      if (tab === 'bans') void loadBans();
      if (tab === 'overview') void loadOverview();
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };

  const liftBan = async (userId: number, username: string) => {
    if (!(await askConfirm(`Lift all chat restrictions for ${username}?`))) return;
    try {
      await call(`/admin/users/${userId}/ban`, { method: 'DELETE' });
      setBans((prev) => prev.filter((b) => b.user_id !== userId));
      setBansTotal((n) => Math.max(0, n - bans.filter((b) => b.user_id === userId).length));
      notify.success(`Restrictions lifted for ${username}`);
    } catch (e) {
      fail(e);
    }
  };

  const resetWarnings = async (userId: number, username: string) => {
    if (!(await askConfirm(`Reset filter warnings for ${username}? Their strike count goes back to 0.`))) return;
    try {
      await call(`/admin/users/${userId}/reset-warnings`, { method: 'POST' });
      setBans((prev) => prev.map((b) => (b.user_id === userId ? { ...b, chat_warnings: 0 } : b)));
      setFlagged((prev) => prev.map((m) => (m.user_id === userId ? { ...m, chat_warnings: 0 } : m)));
      setLiveMessages((prev) => prev.map((m) => (m.userId === userId ? { ...m, chatWarnings: 0 } : m)));
      notify.success(`Warnings reset for ${username}`);
    } catch (e) {
      fail(e);
    }
  };

  const saveRoom = async () => {
    if (!editRoom || busy) return;
    setBusy(true);
    try {
      const updated = await call<Room>(`/admin/rooms/${editRoom.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editRoom.name,
          description: editRoom.description,
          icon: editRoom.icon,
          isActive: editRoom.isActive,
          sortOrder: Number.isFinite(editRoom.sortOrder) ? editRoom.sortOrder : 0,
        }),
      });
      setRooms((prev) =>
        prev
          .map((r) => (r.id === editRoom.id ? { ...r, ...updated } : r))
          .sort((a, b) => a.sortOrder - b.sortOrder),
      );
      setEditRoom(null);
      notify.success('Room updated');
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  };

  const TABS: { id: Tab; label: string; badge?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'live', label: 'Live feed' },
    { id: 'flagged', label: 'Flagged', badge: overview?.flaggedOpen },
    { id: 'bans', label: 'Bans', badge: overview?.activeBans },
    { id: 'rooms', label: 'Rooms' },
  ];

  const roomActionBtn = buttonClassName({ variant: 'secondary', size: 'sm' });

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--text)] w-full min-w-0 max-w-full overflow-x-hidden">
      <AdminSidebar />

      <main className="admin-main-sibling section-ux-admin-chat min-w-0">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text)]">Community</h1>
            <p className="text-[var(--text-muted)] text-sm mt-1">
              Watch live activity, moderate messages, manage restrictions, and configure rooms.
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/community" target="_blank" className={buttonClassName({ variant: 'secondary', size: 'sm' })}>
              Open community ↗
            </Link>
            <button type="button" onClick={refreshCurrent} className={buttonClassName({ variant: 'ghost', size: 'sm' })}>
              Refresh
            </button>
          </div>
        </div>
        <AdminHubTabs hub="moderation" />

        <div className="flex gap-1 mb-6 border-b border-[var(--separator)] overflow-x-auto scrollbar-hide">
          {TABS.map((t) => (
            <button
              type="button"
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                tab === t.id
                  ? 'border-[var(--primary)] text-[var(--primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {t.label}
              {t.badge ? <span className={chipTone.danger}>{t.badge}</span> : null}
            </button>
          ))}
        </div>

        {loading && <div className="text-center py-12 text-sm text-[var(--text-tertiary)]">Loading…</div>}

        {tab === 'overview' && !loading && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard label="Online now" value={overview.totalOnline} hint={`${overview.membersOnline} signed-in members`} tone="live" />
              <StatCard label="Tipsters online" value={overview.tipstersOnline} hint="Shown in the header teaser" tone="live" />
              <StatCard label="Messages today" value={overview.messagesToday} hint={`${overview.chattersToday} people chatted`} />
              <StatCard label="Open flags" value={overview.flaggedOpen} hint={`${overview.reportsToday} reports today · ${overview.activeBans} active restrictions`} tone="alert" />
            </div>

            <section>
              <h2 className="text-sm font-semibold text-[var(--text-muted)] mb-2">Rooms</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {rooms.map((room) => (
                  <div key={room.id} className="bg-[var(--card)] border border-[var(--separator)] rounded-[var(--radius-lg)] p-4 min-w-0">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl shrink-0" aria-hidden>{room.icon}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 font-semibold truncate">
                          {room.name}
                          {!room.isActive && <span className={chipTone.danger}>Closed</span>}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {room.todayMessages ?? 0} today · {room.activeInRoom ?? 0} active
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setLiveRoom(room.slug);
                          setTab('live');
                        }}
                        className={roomActionBtn}
                      >
                        Watch
                      </button>
                    </div>
                    {room.pinnedMessage && (
                      <div className="mt-3 flex items-start gap-2 text-xs bg-[var(--fill-secondary)] rounded-[var(--radius-sm)] px-3 py-2">
                        <span className={chipTone.primary}>Pinned</span>
                        <span className="min-w-0 flex-1 text-[var(--text-muted)] line-clamp-2">
                          <strong className="text-[var(--text)]">{room.pinnedMessage.username}:</strong> {room.pinnedMessage.content}
                        </span>
                        <button type="button" onClick={() => unpin(room.slug)} className="shrink-0 text-[var(--primary)] font-semibold hover:underline">
                          Unpin
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'live' && !loading && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Room"
                value={liveRoom}
                onChange={(e) => setLiveRoom(e.target.value)}
                className={fieldControlClassName(undefined, 'w-full sm:w-64')}
              >
                {rooms.map((r) => (
                  <option key={r.slug} value={r.slug}>
                    {r.icon} {r.name}
                    {!r.isActive ? ' (closed)' : ''}
                  </option>
                ))}
              </select>
              <span className="text-xs text-[var(--text-tertiary)] inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden />
                Auto-refreshes every 15s · newest first
              </span>
            </div>

            {liveMessages.length === 0 ? (
              <Empty>No messages in this room yet.</Empty>
            ) : (
              <div className="bg-[var(--card)] border border-[var(--separator)] rounded-[var(--radius-lg)] divide-y divide-[var(--separator)]">
                {liveMessages.map((m) => {
                  const pinned = livePinnedId === m.id;
                  return (
                    <div key={m.id} className={`px-4 py-3 flex gap-3 items-start ${m.isDeleted ? 'opacity-50' : ''}`}>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-semibold text-sm text-[var(--text)]">{m.username ?? 'Deleted user'}</span>
                          {m.role === 'tipster' && <span className={chipTone.primary}>Tipster</span>}
                          {m.role === 'admin' && <span className={chipTone.muted}>Admin</span>}
                          {pinned && <span className={chipTone.primary}>Pinned</span>}
                          {m.isFlagged && !m.isDeleted && <span className={chipTone.danger}>{m.flaggedCount} reports</span>}
                          {m.chatWarnings > 0 && <span className={chipTone.warn}>{m.chatWarnings} warnings</span>}
                          {m.isDeleted && <span className={chipTone.muted}>Deleted</span>}
                          <span className="text-[var(--text-tertiary)]" title={new Date(m.createdAt).toLocaleString()}>
                            {timeAgo(m.createdAt)}
                          </span>
                        </div>
                        <p className={`mt-1 text-sm text-[var(--text)] break-words ${m.isDeleted ? 'line-through' : ''}`}>{m.content}</p>
                      </div>
                      {!m.isDeleted && (
                        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                          {pinned ? (
                            <button type="button" onClick={() => unpin(liveRoom)} className={roomActionBtn}>Unpin</button>
                          ) : (
                            <button type="button" onClick={() => pinMessage(m.id)} className={roomActionBtn}>Pin</button>
                          )}
                          {m.role !== 'admin' && m.username && (
                            <button type="button" onClick={() => openBanModal(m.username)} className={roomActionBtn}>Mute/Ban</button>
                          )}
                          <button type="button" onClick={() => deleteMessage(m.id)} className={buttonClassName({ variant: 'destructive', size: 'sm' })}>
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {liveHasMore && (
              <div className="text-center">
                <button type="button" onClick={loadOlderLive} disabled={liveLoadingOlder} className={buttonClassName({ variant: 'ghost', size: 'sm' })}>
                  {liveLoadingOlder ? 'Loading…' : 'Load older'}
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'flagged' && !loading && (
          <div className="space-y-3">
            {flagged.length === 0 ? (
              <Empty>No flagged messages — the community is clean.</Empty>
            ) : (
              flagged.map((msg) => (
                <div key={msg.id} className="bg-[var(--card)] rounded-[var(--radius-lg)] p-4 border border-[var(--separator)]">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        <span className="font-semibold text-sm">{msg.username}</span>
                        <span className={chipTone.muted}>{msg.room_name}</span>
                        <span className={chipTone.danger}>
                          {msg.flagged_count} flags · {msg.report_count} reports
                        </span>
                        {msg.chat_warnings > 0 && <span className={chipTone.warn}>{msg.chat_warnings} warnings</span>}
                      </div>
                      <p className="text-[var(--text)] text-sm bg-[var(--fill-secondary)] rounded-[var(--radius-sm)] px-3 py-2 break-words">{msg.content}</p>
                      <p className="text-xs text-[var(--text-tertiary)] mt-1">{new Date(msg.created_at).toLocaleString()}</p>
                    </div>
                    <div className="flex flex-row sm:flex-col gap-2 shrink-0 w-full sm:w-32">
                      <button type="button" onClick={() => dismissFlag(msg.id)} className={buttonClassName({ variant: 'secondary', size: 'sm', className: 'flex-1' })}>
                        Keep
                      </button>
                      <button type="button" onClick={() => deleteMessage(msg.id)} className={buttonClassName({ variant: 'destructive', size: 'sm', className: 'flex-1' })}>
                        Delete
                      </button>
                      <button type="button" onClick={() => openBanModal(msg.username)} className={buttonClassName({ variant: 'ghost', size: 'sm', className: 'flex-1' })}>
                        Mute/Ban
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'bans' && !loading && (
          <div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-4">
              <p className="text-sm text-[var(--text-muted)]">
                {bansTotal} active restriction{bansTotal === 1 ? '' : 's'}
              </p>
              <button type="button" onClick={() => openBanModal()} className={buttonClassName({ size: 'sm', className: 'w-full sm:w-auto' })}>
                + Mute or ban a user
              </button>
            </div>
            {bans.length === 0 ? (
              <Empty>No active mutes or bans.</Empty>
            ) : (
              <div className="overflow-x-auto bg-[var(--card)] border border-[var(--separator)] rounded-[var(--radius-lg)]">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-[var(--text-muted)] border-b border-[var(--separator)]">
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Reason</th>
                      <th className="px-4 py-3">Expires</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {bans.map((ban) => (
                      <tr key={ban.id}>
                        <td className="px-4 py-3 font-medium">
                          {ban.username}
                          {ban.chat_warnings > 0 && <span className={`${chipTone.warn} ml-2`}>{ban.chat_warnings} warnings</span>}
                        </td>
                        <td className="px-4 py-3">
                          <span className={ban.ban_type === 'ban' ? chipTone.danger : chipTone.warn}>{ban.ban_type.toUpperCase()}</span>
                        </td>
                        <td className="px-4 py-3 text-[var(--text-muted)]">{ban.reason || '—'}</td>
                        <td className="px-4 py-3 text-[var(--text-muted)] whitespace-nowrap">
                          {ban.expires_at ? new Date(ban.expires_at).toLocaleString() : 'Permanent'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-3 text-xs font-semibold whitespace-nowrap">
                            {ban.chat_warnings > 0 && (
                              <button type="button" onClick={() => resetWarnings(ban.user_id, ban.username)} className="text-[var(--text-muted)] hover:text-[var(--text)]">
                                Reset warnings
                              </button>
                            )}
                            <button type="button" onClick={() => liftBan(ban.user_id, ban.username)} className="text-[var(--primary)] hover:underline">
                              Lift
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'rooms' && !loading && (
          <div className="space-y-3">
            {rooms.map((room) => (
              <div key={room.id} className="bg-[var(--card)] rounded-[var(--radius-lg)] p-4 border border-[var(--separator)] flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-2xl shrink-0" aria-hidden>{room.icon}</span>
                  <div className="min-w-0">
                    <div className="font-medium flex flex-wrap items-center gap-2">
                      {room.name}
                      <span className={room.isActive ? chipTone.ok : chipTone.danger}>{room.isActive ? 'Open' : 'Closed'}</span>
                      <span className={chipTone.muted}>/{room.slug} · order {room.sortOrder}</span>
                    </div>
                    <p className="text-sm text-[var(--text-muted)] truncate">{room.description || 'No description'}</p>
                  </div>
                </div>
                <button type="button" onClick={() => setEditRoom({ ...room })} className={buttonClassName({ variant: 'secondary', size: 'sm', className: 'w-full sm:w-auto shrink-0' })}>
                  Edit
                </button>
              </div>
            ))}
          </div>
        )}
      </main>

      {banModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={() => !busy && setBanModal(null)}>
          <div className="bg-[var(--card)] rounded-[var(--radius-lg)] p-6 w-full max-w-md border border-[var(--border)]" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-lg mb-4">{banModal.locked ? `Restrict ${banModal.user}` : 'Mute or ban a user'}</h3>

            {!banModal.locked && (
              <div className="mb-4">
                <Input
                  id="admin-chat-ban-user"
                  label="Username or user ID"
                  type="text"
                  autoFocus
                  value={banModal.user}
                  placeholder="e.g. johndoe or 42"
                  onChange={(e) => setBanModal({ ...banModal, user: e.target.value })}
                />
              </div>
            )}

            <div className="mb-4">
              <span className="block text-sm text-[var(--text-muted)] mb-1">Action</span>
              <div className="flex gap-2">
                {(['mute', 'ban'] as const).map((t) => (
                  <button
                    type="button"
                    key={t}
                    onClick={() => {
                      setBanType(t);
                      if (t === 'mute' && banDuration === 'permanent') setBanDuration('60');
                    }}
                    className={`flex-1 py-2 rounded-[var(--radius-sm)] text-sm font-medium border transition-colors ${
                      banType === t ? 'bg-[var(--primary)] border-[var(--primary)] text-white' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {t === 'mute' ? 'Mute (can read)' : 'Ban (no access)'}
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-4">
              <Field label="Duration" htmlFor="admin-chat-ban-duration">
                <select id="admin-chat-ban-duration" value={banDuration} onChange={(e) => setBanDuration(e.target.value)} className={fieldControlClassName()}>
                  <option value="30">30 minutes</option>
                  <option value="60">1 hour</option>
                  <option value="1440">24 hours</option>
                  <option value="10080">7 days</option>
                  <option value="43200">30 days</option>
                  {banType === 'ban' && <option value="permanent">Permanent</option>}
                </select>
              </Field>
            </div>

            <div className="mb-6">
              <Input
                id="admin-chat-ban-reason"
                label="Reason"
                type="text"
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                placeholder="Internal note for the moderation log"
              />
            </div>

            <div className="flex gap-3">
              <button type="button" onClick={submitBan} disabled={busy} className={buttonClassName({ variant: 'destructive', className: 'flex-1' })}>
                {busy ? 'Saving…' : `Confirm ${banType === 'mute' ? 'mute' : 'ban'}`}
              </button>
              <button type="button" onClick={() => setBanModal(null)} disabled={busy} className={buttonClassName({ variant: 'secondary', className: 'flex-1' })}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {editRoom && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={() => !busy && setEditRoom(null)}>
          <div className="bg-[var(--card)] rounded-[var(--radius-lg)] p-6 w-full max-w-md border border-[var(--border)]" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-lg mb-4">
              Edit room: {editRoom.icon} {editRoom.name}
            </h3>

            <div className="grid grid-cols-[5rem_1fr] gap-3 mb-4">
              <Input
                id="admin-chat-room-icon"
                label="Icon"
                type="text"
                maxLength={10}
                value={editRoom.icon || ''}
                onChange={(e) => setEditRoom({ ...editRoom, icon: e.target.value })}
              />
              <Input
                id="admin-chat-room-name"
                label="Room name"
                type="text"
                maxLength={100}
                value={editRoom.name}
                onChange={(e) => setEditRoom({ ...editRoom, name: e.target.value })}
              />
            </div>

            <div className="mb-4">
              <Input
                id="admin-chat-room-description"
                label="Description"
                type="text"
                maxLength={255}
                value={editRoom.description || ''}
                onChange={(e) => setEditRoom({ ...editRoom, description: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 mb-6 items-end">
              <Input
                id="admin-chat-room-order"
                label="Sort order"
                type="number"
                value={String(editRoom.sortOrder ?? 0)}
                onChange={(e) => setEditRoom({ ...editRoom, sortOrder: parseInt(e.target.value, 10) || 0 })}
              />
              <button
                type="button"
                role="switch"
                aria-checked={editRoom.isActive}
                onClick={() => setEditRoom({ ...editRoom, isActive: !editRoom.isActive })}
                className={`min-h-[44px] rounded-[var(--radius)] text-sm font-semibold border transition-colors ${
                  editRoom.isActive
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-[var(--destructive)]/40 bg-[var(--destructive)]/10 text-[var(--destructive)]'
                }`}
              >
                {editRoom.isActive ? 'Open to posts' : 'Closed'}
              </button>
            </div>

            <div className="flex gap-3">
              <button type="button" onClick={saveRoom} disabled={busy} className={buttonClassName({ className: 'flex-1' })}>
                {busy ? 'Saving…' : 'Save changes'}
              </button>
              <button type="button" onClick={() => setEditRoom(null)} disabled={busy} className={buttonClassName({ variant: 'secondary', className: 'flex-1' })}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
