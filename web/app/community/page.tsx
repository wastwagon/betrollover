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
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { loginRedirectUrl } from '@/lib/login-redirect-path';
import { filterDiscoveryChatRooms, isDiscoveryChatRoomAllowed } from '@/lib/football-only-discovery';
import { IconChat } from '@/components/ios/icons';
const ALLOWED_REACTIONS = ['👍', '❤️', '😂', '🔥'];
const POLL_INTERVAL = 3000; // 3 s normal, slows to 8 s if idle

interface Room {
  id: number;
  slug: string;
  name: string;
  description: string;
  icon: string;
  todayMessages: number;
  activeInRoom?: number;
  pinnedMessageId?: number;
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
  const [pinnedMsg, setPinnedMsg] = useState<Message | null>(null);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [reportingId, setReportingId] = useState<number | null>(null);

  const lastIdRef = useRef(0);
  const idleCountRef = useRef(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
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

    fetch(`${getApiUrl()}/chat/rooms/${activeSlug}/messages?limit=100`)
      .then((r) => r.json())
      .then((data: unknown) => {
        const arr = Array.isArray(data) ? data : [];
        setMessages(arr);
        if (arr.length > 0) lastIdRef.current = (arr[arr.length - 1] as Message).id;
        setLoading(false);
        setUnseenCount(0);
        scrollToBottom('auto');
      })
      .catch(() => setLoading(false));
  }, [activeSlug, scrollToBottom]);

  // Fetch pinned message if room has one
  useEffect(() => {
    const room = rooms.find((r) => r.slug === activeSlug);
    if (room?.pinnedMessageId) {
      const pinned = messages.find((m) => m.id === room.pinnedMessageId);
      setPinnedMsg(pinned || null);
    } else {
      setPinnedMsg(null);
    }
  }, [rooms, activeSlug, messages]);

  // Adaptive polling
  const poll = useCallback(async () => {
    if (document.hidden) return;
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
    if (intervalRef.current) clearInterval(intervalRef.current);
    const delay = idleCountRef.current >= 5 ? 8000 : POLL_INTERVAL;
    intervalRef.current = setInterval(poll, delay);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [poll]);

  // Send message
  const handleSend = async () => {
    if (!input.trim() || sending) return;
    const token = getToken();
    if (!token) { setError('You must be logged in to chat'); return; }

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
        setError(getApiErrorMessage(data, 'Failed to send message'));
      } else {
        setMessages((prev) => {
          const exists = prev.some((m) => m.id === data.id);
          if (exists) return prev;
          return [...prev, data];
        });
        lastIdRef.current = Math.max(lastIdRef.current, data.id);
        setInput('');
        scrollToBottom();
      }
    } catch {
      setError('Network error. Please try again.');
    }
    setSending(false);
  };

  const handleReact = async (messageId: number, emoji: string) => {
    const token = getToken();
    if (!token) return;
    const res = await fetch(`${getApiUrl()}/chat/messages/${messageId}/react`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ emoji }),
    });
    if (res.ok) {
      const reactions = await res.json();
      setMessages((prev) => prev.map((m) => m.id === messageId ? { ...m, reactions } : m));
    }
  };

  const handleReport = async (messageId: number) => {
    const token = getToken();
    if (!token) return;
    await fetch(`${getApiUrl()}/chat/messages/${messageId}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ reason: 'spam' }),
    });
    setReportingId(null);
  };

  const activeRoom = rooms.find((r) => r.slug === activeSlug);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)] w-full min-w-0 max-w-full overflow-x-hidden">
      <UnifiedHeader />

      <main className="section-ux-community-shell w-full min-w-0" style={{ height: 'calc(100dvh - 140px)' }}>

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
            <div className="px-4 py-2 bg-[var(--primary-light)] border-b border-[var(--primary)]/25 flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-2">
              <span className="text-[var(--primary)] text-sm shrink-0"></span>
              <p className="text-sm text-[var(--text)] flex-1 min-w-0 break-words">{pinnedMsg.content}</p>
              <span className="text-xs text-[var(--text-muted)] shrink-0 sm:ml-auto">{pinnedMsg.user.username}</span>
            </div>
          )}

          {/* Messages */}
          <div className="relative flex-1 min-h-0 flex flex-col">
          <div
            ref={listRef}
            onScroll={handleListScroll}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4"
          >
            {loading ? (
              <div className="flex items-center justify-center h-full text-[var(--text-muted)]">
                <div className="text-center">
                  <div className="w-8 h-8 border-2 border-[var(--primary)] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                  <p className="text-sm">{t('community.loading_messages')}</p>
                </div>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-[var(--text-muted)] space-y-2">
                {activeRoom?.icon ? (
                  <span className="text-5xl" aria-hidden>{activeRoom.icon}</span>
                ) : (
                  <IconChat className="w-12 h-12 text-[var(--text-tertiary)]" />
                )}
                <p className="font-medium">{t('community.no_messages')}</p>
                <p className="text-sm">{t('community.empty_invite')}</p>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className="flex gap-3 group">
                  <Avatar user={msg.user} size={36} />
                  <div className="flex-1 min-w-0">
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
                    <p className="text-[var(--text)] text-sm leading-relaxed break-words">{msg.content}</p>

                    {/* Reactions */}
                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                      {ALLOWED_REACTIONS.map((emoji) => {
                        const count = msg.reactions[emoji] || 0;
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleReact(msg.id, emoji)}
                            className={`text-sm px-2 py-0.5 rounded-sm border transition-colors ${
                              count > 0
                                ? 'border-[var(--primary)] bg-[var(--primary-light)] text-[var(--text)]'
                                : 'border-[var(--separator)] text-[var(--text-tertiary)] hover:border-[var(--text-muted)]'
                            }`}
                          >
                            {emoji}{count > 0 && <span className="ml-1 text-xs">{count}</span>}
                          </button>
                        );
                      })}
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
              ))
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

          {/* Full-width ad above input */}
          <div className="px-4 py-2 border-t border-[var(--separator)]">
            <AdSlot zoneSlug="community-above-input" fullWidth className="w-full" />
          </div>
          {/* Input area */}
          <div className="px-4 py-3 border-t border-[var(--separator)]">
            {error && (
              <p className="text-[var(--destructive)] text-xs mb-2 px-1">{error}</p>
            )}
            {currentUser ? (
              <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
                <div className="flex-1 min-w-0">
                  <Input
                    id="community-composer"
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSend()}
                    placeholder={t('community.send_placeholder', { room: activeRoom?.name || '' })}
                    maxLength={500}
                  />
                </div>
                <Button
                  type="button"
                  onClick={handleSend}
                  disabled={sending || !input.trim()}
                  size="sm"
                  className="w-full sm:w-auto shrink-0"
                >
                  {sending ? t('community.sending') : t('community.send')}
                </Button>
              </div>
            ) : (
              <div className="text-center py-2">
                <span className="text-[var(--text-muted)] text-sm">
                  <Link href={loginRedirectUrl()} className="text-[var(--primary)] hover:underline font-medium">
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
