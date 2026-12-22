'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { AppFooter } from '@/components/AppFooter';
import { AdSlot } from '@/components/AdSlot';
import { useT } from '@/context/LanguageContext';
import { getApiUrl } from '@/lib/site-config';
import { getApiErrorMessage } from '@/lib/api-error-message';
import { Input } from '@/components/ui/Input';
import { loginRedirectUrl } from '@/lib/login-redirect-path';
import { filterDiscoveryChatRooms, isDiscoveryChatRoomAllowed } from '@/lib/football-only-discovery';
import { IconChat } from '@/components/ios/icons';
import { useAppFeedback } from '@/components/feedback/AppFeedback';
const ALLOWED_REACTIONS = ['👍', '❤️', '😂', '🔥'];
const POLL_INTERVAL = 3000;
const POLL_IDLE_INTERVAL = 8000;
const PAGE_SIZE = 100;
const READ_ONLY_ROOMS = new Set(['announcements']);

interface Room {
  id: number;
  slug: string;
  name: string;
  description: string;
  icon: string;
  todayMessages: number;
  activeInRoom?: number;
  pinnedMessageId?: number;
  pinnedMessage?: { id: number; content: string; username: string } | null;
}

interface ChatUser {
  id: number;
  username: string;
  role: string;
  avatar?: string;
  countryCode?: string;
  flagEmoji?: string;
}

interface Message {
  id: number;
  roomId: number;
  content: string;
  createdAt: string;
  isFlagged?: boolean;
  user: ChatUser;
  reactions: Record<string, number>;
}

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('token');
}

function timeAgo(
  dateStr: string,
  t: (key: string, vars?: Record<string, string>) => string,
): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return t('community.time_sec', { n: String(s) });
  const m = Math.floor(s / 60);
  if (m < 60) return t('community.time_min', { n: String(m) });
  const h = Math.floor(m / 60);
  if (h < 24) return t('community.time_hour', { n: String(h) });
  return t('community.time_day', { n: String(Math.floor(h / 24)) });
}

function UserBadge({ role }: { role: string }) {
  const t = useT();
  if (role === 'admin') {
    return (
      <span className="ml-1 px-1 py-0.5 text-[10px] bg-[var(--destructive)] text-white rounded font-bold">
        {t('community.badge_admin')}
      </span>
    );
  }
  if (role === 'tipster') {
    return (
      <span className="ml-1 px-1 py-0.5 text-[10px] bg-[var(--primary)] text-white rounded font-bold">
        ✓ {t('community.badge_tipster')}
      </span>
    );
  }
  return null;
}

function Avatar({ user, size = 32 }: { user: ChatUser; size?: number }) {
  const initials = (user.username || '?')[0].toUpperCase();
  if (user.avatar) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={user.avatar}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        className="rounded-full object-cover shrink-0 bg-[var(--fill-secondary)]"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className="rounded-full flex items-center justify-center text-white font-bold shrink-0"
      style={{
        width: size, height: size, fontSize: size * 0.4,
        background:
          user.role === 'admin'
            ? 'var(--destructive)'
            : user.role === 'tipster'
              ? 'var(--primary)'
              : 'var(--text-muted)',
      }}
    >
      {initials}
    </div>
  );
}

function CommunityPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const t = useT();
  const activeSlug = searchParams.get('room') || 'general';

  const [rooms, setRooms] = useState<Room[]>([]);
  const [totalOnline, setTotalOnline] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [reportingId, setReportingId] = useState<number | null>(null);
  const [pickerFor, setPickerFor] = useState<number | null>(null);
  const { notify } = useAppFeedback();

  const lastIdRef = useRef(0);
  const idleCountRef = useRef(0);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const [unseenCount, setUnseenCount] = useState(0);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (!el) return;
      el.scrollTo({ top: el.scrollHeight, behavior });
      nearBottomRef.current = true;
      setUnseenCount(0);
    });
  }, []);

  const handleListScroll = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    nearBottomRef.current = near;
    if (near) setUnseenCount(0);
  }, []);

  // Load current user (uses /users/me - same as header)
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    fetch(`${getApiUrl()}/users/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => { if (d?.id) setCurrentUser(d); })
      .catch(() => {});
  }, []);

  // Load rooms and presence (total online + active per room), refresh every 30s
  const refreshRoomsAndPresence = useCallback(() => {
    Promise.all([
      fetch(`${getApiUrl()}/chat/rooms`).then((r) => r.json()),
      fetch(`${getApiUrl()}/chat/presence`).then((r) => r.json()),
    ])
      .then(([roomsData, presenceData]) => {
        const raw = Array.isArray(roomsData) ? roomsData : [];
        setRooms(filterDiscoveryChatRooms(raw));
        setTotalOnline(typeof presenceData?.totalOnline === 'number' ? presenceData.totalOnline : null);
      })
      .catch(() => {
        setRooms([]);
        setTotalOnline(null);
      });
  }, []);

  useEffect(() => {
    refreshRoomsAndPresence();
    const interval = setInterval(refreshRoomsAndPresence, 30000);
    return () => clearInterval(interval);
  }, [refreshRoomsAndPresence]);

  // Hidden sport rooms stay out of the sidebar; send leftover deep-links to General.
  useEffect(() => {
    if (rooms.length === 0) return;
    if (!rooms.some((r) => r.slug === activeSlug)) {
      router.replace('/community?room=general');
    }
  }, [rooms, activeSlug, router]);

  // Load initial messages when room changes
  useEffect(() => {
    if (!isDiscoveryChatRoomAllowed(activeSlug)) {
      setLoading(false);
      setMessages([]);
      return;
    }
    setLoading(true);
    setMessages([]);
    lastIdRef.current = 0;
    idleCountRef.current = 0;

    fetch(`${getApiUrl()}/chat/rooms/${activeSlug}/messages?limit=${PAGE_SIZE}`)
      .then((r) => r.json())
      .then((data: unknown) => {
        const arr = Array.isArray(data) ? data : [];
        setMessages(arr);
        setHasMore(arr.length >= PAGE_SIZE);
        if (arr.length > 0) lastIdRef.current = (arr[arr.length - 1] as Message).id;
        setLoading(false);
        setUnseenCount(0);
        scrollToBottom('auto');
      })
      .catch(() => setLoading(false));
  }, [activeSlug, scrollToBottom]);

  const loadOlder = useCallback(async () => {
    const first = messages[0];
    const el = listRef.current;
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await fetch(`${getApiUrl()}/chat/rooms/${activeSlug}/messages?limit=${PAGE_SIZE}&before_id=${first.id}`);
      const data: unknown = await res.json();
      const older = Array.isArray(data) ? (data as Message[]) : [];
      const prevHeight = el?.scrollHeight ?? 0;
      setMessages((prev) => {
        const existing = new Set(prev.map((m) => m.id));
        return [...older.filter((m) => !existing.has(m.id)), ...prev];
      });
      setHasMore(older.length >= PAGE_SIZE);
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - prevHeight;
      });
    } catch {
      notify.error(t('community.network_error'));
    } finally {
      setLoadingOlder(false);
    }
  }, [messages, loadingOlder, activeSlug, notify, t]);

  const poll = useCallback(async () => {
    if (!isDiscoveryChatRoomAllowed(activeSlug)) return;
    try {
      const res = await fetch(`${getApiUrl()}/chat/rooms/${activeSlug}/poll?after_id=${lastIdRef.current}`);
      if (!res.ok) return;
      const newMsgs: Message[] = await res.json();
      if (newMsgs.length > 0) {
        setMessages((prev) => {
          const existing = new Set(prev.map((m) => m.id));
          const added = newMsgs.filter((m) => !existing.has(m.id));
          return [...prev, ...added];
        });
        lastIdRef.current = newMsgs[newMsgs.length - 1].id;
        idleCountRef.current = 0;
        if (nearBottomRef.current) scrollToBottom();
        else setUnseenCount((n) => n + newMsgs.length);
      } else {
        idleCountRef.current += 1;
      }
    } catch {}
  }, [activeSlug, scrollToBottom]);

  useEffect(() => {
    let cancelled = false;
    const schedule = () => {
      if (cancelled) return;
      const delay = idleCountRef.current >= 5 ? POLL_IDLE_INTERVAL : POLL_INTERVAL;
      pollTimerRef.current = setTimeout(async () => {
        if (!document.hidden) await poll();
        schedule();
      }, delay);
    };
    const onVisible = () => {
      if (document.hidden) return;
      idleCountRef.current = 0;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      void poll().then(schedule);
    };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [poll]);

  // Send message
  const handleSend = async () => {
    if (!input.trim() || sending) return;
    const token = getToken();
    if (!token) { setError(t('community.login_to_chat')); return; }

    setSending(true);
    setError('');
    try {
      const res = await fetch(`${getApiUrl()}/chat/rooms/${activeSlug}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ content: input.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(getApiErrorMessage(data, t('community.send_failed')));
      } else {
        setMessages((prev) => {
          const exists = prev.some((m) => m.id === data.id);
          if (exists) return prev;
          return [...prev, data];
        });
        lastIdRef.current = Math.max(lastIdRef.current, data.id);
        idleCountRef.current = 0;
        setInput('');
        scrollToBottom();
      }
    } catch {
      setError(t('community.network_error'));
    }
    setSending(false);
  };

  const handleReact = async (messageId: number, emoji: string) => {
    const token = getToken();
    if (!token) {
      notify.info(t('community.sign_in_to_react'));
      return;
    }
    try {
      const res = await fetch(`${getApiUrl()}/chat/messages/${messageId}/react`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ emoji }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setMessages((prev) => prev.map((m) => m.id === messageId ? { ...m, reactions: data ?? {} } : m));
      } else {
        notify.error(getApiErrorMessage(data, t('community.send_failed')));
      }
    } catch {
      notify.error(t('community.network_error'));
    }
  };

  const handleReport = async (messageId: number) => {
    const token = getToken();
    setReportingId(null);
    if (!token) return;
    try {
      const res = await fetch(`${getApiUrl()}/chat/messages/${messageId}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: 'spam' }),
      });
      if (res.ok) notify.success(t('community.report_sent'));
      else notify.error(getApiErrorMessage(await res.json().catch(() => null), t('community.send_failed')));
    } catch {
      notify.error(t('community.network_error'));
    }
  };

  const activeRoom = rooms.find((r) => r.slug === activeSlug);
  const pinnedMsg = activeRoom?.pinnedMessage ?? null;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)] w-full min-w-0 max-w-full overflow-x-hidden">
      <UnifiedHeader />

      <main className="section-ux-community-shell w-full min-w-0" style={{ height: 'calc(100dvh - 140px)', minHeight: '26rem', flex: 'none' }}>

        {/* Room sidebar */}
        <aside className="w-64 shrink-0 hidden md:flex flex-col gap-1">
          <h2 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider mb-2 px-2">{t('community.rooms_section')}</h2>
          {rooms.map((room) => {
            const selected = activeSlug === room.slug;
            return (
              <button
                key={room.slug}
                type="button"
                onClick={() => router.push(`/community?room=${room.slug}`)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-sm text-left transition-all ${
                  selected
                    ? 'bg-[var(--primary)] text-white'
                    : 'text-[var(--text-muted)] hover:bg-[var(--fill-secondary)]'
                }`}
              >
                <span className="text-xl">{room.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-sm truncate">{room.name}</div>
                  <div
                    className={`flex items-center gap-2 text-xs ${
                      selected ? 'text-white/90' : 'text-[var(--text-tertiary)]'
                    }`}
                  >
                    {room.todayMessages > 0 && (
                      <span
                        className={
                          selected
                            ? 'inline-flex items-center font-semibold text-[11px] leading-none px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-white text-[var(--text)]'
                            : undefined
                        }
                      >
                        {t('community.messages_today_badge', { count: String(room.todayMessages) })}
                      </span>
                    )}
                    {(room.activeInRoom ?? 0) > 0 && (
                      <span className={selected ? 'font-medium text-white' : 'text-[var(--success)]'}>
                        {t('community.chatting', { count: String(room.activeInRoom) })}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}

          {/* Disclaimer */}
          <div className="mt-4 p-3 bg-[var(--card)] rounded-lg text-xs text-[var(--text-tertiary)] leading-relaxed border border-[var(--separator)]">
            <p className="font-semibold text-[var(--text-muted)] mb-1">{t('community.rules_title')}</p>
            <ul className="space-y-0.5 list-disc list-inside">
              <li>{t('community.rule1')}</li>
              <li>{t('community.rule2')}</li>
              <li>{t('community.rule3')}</li>
              <li>{t('community.rule4')}</li>
            </ul>
          </div>
          {/* Ad slot - sidebar below rules */}
          <div className="mt-4">
            <AdSlot zoneSlug="community-sidebar" />
          </div>
        </aside>

        {/* Chat panel + right ad column */}
        <div className="flex-1 flex gap-2 sm:gap-4 min-w-0">
          <div className="flex-1 flex flex-col bg-[var(--card)] rounded-xl overflow-hidden border border-[var(--separator)] min-w-0">

          {/* Room header */}
          <div className="px-3 sm:px-4 py-3 border-b border-[var(--separator)] flex items-center gap-2 min-w-0">
            <span className="text-2xl shrink-0">{activeRoom?.icon}</span>
            <div className="min-w-0">
              <h1 className="font-bold text-[var(--text)] truncate">{activeRoom?.name || t('common.loading')}</h1>
              {activeRoom?.description && (
                <p className="text-xs text-[var(--text-muted)]">{activeRoom.description}</p>
              )}
            </div>
            <div className="ml-auto shrink-0 flex items-center gap-1.5 rounded-[var(--radius-xs)] bg-[var(--fill-secondary)] px-2 py-1 text-xs text-[var(--text-muted)]">
              <span className="w-2 h-2 rounded-full bg-[var(--success)] animate-pulse" aria-hidden />
              {totalOnline !== null ? (
                <span>{totalOnline === 1 ? t('community.users_online', { count: '1' }) : t('community.users_online_plural', { count: String(totalOnline) })}</span>
              ) : (
                <span>—</span>
              )}
            </div>
          </div>
          {/* Mobile room picker — leading chips; desktop uses the sidebar */}
          <div
            className="md:hidden px-3 py-2 border-b border-[var(--separator)] flex gap-2 overflow-x-auto overscroll-x-contain scrollbar-hide"
            role="tablist"
            aria-label={t('community.choose_room')}
          >
            {rooms.map((room) => (
              <button
                key={room.slug}
                type="button"
                role="tab"
                aria-selected={activeSlug === room.slug}
                onClick={() => router.push(`/community?room=${room.slug}`)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm font-medium border transition-colors ${
                  activeSlug === room.slug
                    ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                    : 'bg-[var(--fill-secondary)] text-[var(--text-muted)] border-[var(--separator)]'
                }`}
              >
                <span aria-hidden>{room.icon}</span>
                {room.name}
              </button>
            ))}
          </div>

          {/* Pinned message */}
          {pinnedMsg && (
            <div className="px-4 py-2 bg-[var(--primary-light)] border-b border-[var(--primary)]/25 flex items-start gap-2">
              <svg className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-label={t('community.pinned')}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 4h6l-1 6 4 3v1H6v-1l4-3-1-6Zm3 10v6" />
              </svg>
              <p className="text-sm text-[var(--text)] flex-1 min-w-0 break-words">{pinnedMsg.content}</p>
              {pinnedMsg.username ? <span className="text-xs text-[var(--text-muted)] shrink-0">{pinnedMsg.username}</span> : null}
            </div>
          )}

          {/* Messages */}
          <div className="relative flex-1 min-h-0 flex flex-col">
          <div
            ref={listRef}
            onScroll={handleListScroll}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4"
          >
            {!loading && hasMore && messages.length > 0 && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={loadOlder}
                  disabled={loadingOlder}
                  className="rounded-[var(--radius-sm)] border border-[var(--separator)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--text)] hover:bg-[var(--fill-secondary)] disabled:opacity-50"
                >
                  {loadingOlder ? t('common.loading') : t('community.load_earlier')}
                </button>
              </div>
            )}
            {loading ? (
              <div className="flex items-center justify-center h-full text-[var(--text-muted)]">
                <div className="text-center">
                  <div className="w-8 h-8 border-2 border-[var(--primary)] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                  <p className="text-sm">{t('community.loading_messages')}</p>
                </div>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-[var(--text-muted)] space-y-2">
                <span className="mb-1 flex h-14 w-14 items-center justify-center rounded-[var(--radius)] bg-[var(--primary-light)] text-[var(--primary)]">
                  <IconChat className="h-7 w-7" />
                </span>
                <p className="font-semibold text-[var(--text)]">{t('community.no_messages')}</p>
                <p className="text-sm">{t('community.empty_invite')}</p>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const prev = idx > 0 ? messages[idx - 1] : null;
                const grouped =
                  !!prev &&
                  prev.user.id === msg.user.id &&
                  new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
                const usedReactions = ALLOWED_REACTIONS.filter((emoji) => (msg.reactions[emoji] || 0) > 0);
                return (
                <div key={msg.id} className={`flex gap-3 group ${grouped ? '-mt-3' : ''}`}>
                  {grouped ? <div className="w-9 shrink-0" aria-hidden /> : <Avatar user={msg.user} size={36} />}
                  <div className="flex-1 min-w-0">
                    {!grouped && (
                    <div className="flex items-center gap-1 mb-0.5 flex-wrap">
                      <span className="font-semibold text-sm">{msg.user.username}</span>
                      {msg.user.flagEmoji && (
                        <span className="text-base leading-none" title={msg.user.countryCode || undefined}>
                          {msg.user.flagEmoji}
                        </span>
                      )}
                      <UserBadge role={msg.user.role} />
                      <span className="text-xs text-[var(--text-tertiary)] ml-1">{timeAgo(msg.createdAt, t)}</span>
                    </div>
                    )}
                    <p className="text-[var(--text)] text-sm leading-relaxed break-words">{msg.content}</p>

                    {/* Reactions */}
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {usedReactions.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => handleReact(msg.id, emoji)}
                          className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--primary)]/30 bg-[var(--primary-light)] px-1.5 py-0.5 text-sm text-[var(--text)] transition-colors hover:border-[var(--primary)]"
                        >
                          {emoji}
                          <span className="text-xs font-semibold tabular-nums">{msg.reactions[emoji]}</span>
                        </button>
                      ))}
                      {pickerFor === msg.id ? (
                        <div className="inline-flex items-center gap-0.5 rounded-[var(--radius-sm)] border border-[var(--separator)] bg-[var(--card)] p-0.5 shadow-sm">
                          {ALLOWED_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => { handleReact(msg.id, emoji); setPickerFor(null); }}
                              className="rounded-[var(--radius-xs)] px-1.5 py-0.5 text-base transition-colors hover:bg-[var(--fill-secondary)]"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPickerFor(msg.id)}
                          aria-label={t('community.add_reaction')}
                          title={t('community.add_reaction')}
                          className="inline-flex h-6 w-7 items-center justify-center rounded-[var(--radius-xs)] text-[var(--text-tertiary)] transition-all hover:bg-[var(--fill-secondary)] hover:text-[var(--text)] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.5 4.5A8.5 8.5 0 1 0 20.5 12M8.5 14.5s1.2 1.5 3.5 1.5 3.5-1.5 3.5-1.5M9 9.5h.01M15 9.5h.01M19 2v5m-2.5-2.5h5" />
                          </svg>
                        </button>
                      )}
                      {currentUser && msg.user.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => setReportingId(reportingId === msg.id ? null : msg.id)}
                          className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-xs text-[var(--text-tertiary)] hover:text-[var(--destructive)] transition-all ml-1"
                        >
                          {t('community.report')}
                        </button>
                      )}
                    </div>

                    {/* Report confirm */}
                    {reportingId === msg.id && (
                      <div className="mt-1 flex items-center gap-2 text-sm">
                        <span className="text-[var(--text-muted)]">{t('community.report_confirm')}</span>
                        <button
                          type="button"
                          onClick={() => handleReport(msg.id)}
                          className="text-[var(--destructive)] hover:opacity-80 font-medium"
                        >
                          {t('community.report_yes')}
                        </button>
                        <button type="button" onClick={() => setReportingId(null)} className="text-[var(--text-tertiary)]">
                          {t('common.cancel')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                );
              })
            )}
          </div>
          {unseenCount > 0 && (
            <button
              type="button"
              onClick={() => scrollToBottom()}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-white shadow-lg hover:bg-[var(--primary-hover)] transition-colors"
            >
              {t('community.new_messages', { count: String(unseenCount) })}
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14m0 0-6-6m6 6 6-6" />
              </svg>
            </button>
          )}
          </div>

          {/* Input area */}
          <div className="px-4 py-3 border-t border-[var(--separator)]">
            {error && (
              <p className="text-[var(--destructive)] text-xs mb-2 px-1">{error}</p>
            )}
            {currentUser && READ_ONLY_ROOMS.has(activeSlug) && currentUser.role !== 'admin' ? (
              <p className="py-2 text-center text-sm text-[var(--text-muted)]">{t('community.read_only_room')}</p>
            ) : currentUser ? (
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <Input
                    id="community-composer"
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder={t('community.send_placeholder', { room: activeRoom?.name || '' })}
                    maxLength={500}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={sending || !input.trim()}
                  aria-label={sending ? t('community.sending') : t('community.send')}
                  className="inline-flex h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius)] bg-[var(--primary)] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-40 disabled:hover:bg-[var(--primary)]"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h13m0 0-5-5m5 5-5 5" />
                  </svg>
                  <span className="hidden sm:inline">{sending ? t('community.sending') : t('community.send')}</span>
                </button>
              </div>
            ) : (
              <div className="text-center py-2">
                <span className="text-[var(--text-muted)] text-sm">
                  <Link href={loginRedirectUrl(`/community?room=${activeSlug}`)} className="text-[var(--primary)] hover:underline font-medium">
                    {t('auth.login')}
                  </Link>{' '}
                  {t('common.or')}{' '}
                  <Link href="/register" className="text-[var(--primary)] hover:underline font-medium">
                    {t('auth.register')}
                  </Link>{' '}
                  {t('community.to_participate_suffix')}
                </span>
              </div>
            )}
          </div>
          </div>
          {/* Right ad column - desktop only */}
          <aside className="w-72 shrink-0 hidden lg:block">
            <div className="lg:sticky lg:top-24">
              <AdSlot zoneSlug="community-chat-right" className="min-h-[250px]" />
            </div>
          </aside>
        </div>
      </main>

      <AppFooter />
    </div>
  );
}

function CommunityPageFallback() {
  const t = useT();
  return (
    <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center text-[var(--text)] w-full min-w-0 max-w-full overflow-x-hidden px-4 text-center">
      {t('community.loading_page')}
    </div>
  );
}

export default function CommunityPage() {
  return (
    <Suspense fallback={<CommunityPageFallback />}>
      <CommunityPageInner />
    </Suspense>
  );
}
