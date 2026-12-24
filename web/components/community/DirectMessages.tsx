'use client';

import { useEffect, useRef, useState } from 'react';
import { useT } from '@/context/LanguageContext';
import { getApiUrl } from '@/lib/site-config';

export interface DmThread {
  id: number;
  peer: { id: number; username: string; displayName: string; role: string; avatar?: string | null };
  lastContent: string;
  lastAt: string;
  unread: number;
}

interface DmMessage {
  id: number;
  senderId: number;
  content: string;
  createdAt: string;
  mine: boolean;
  seen: boolean;
}

function authHeaders(): HeadersInit {
  const token = typeof window === 'undefined' ? null : localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' };
}

export function DirectMessages({
  open,
  threadId,
  onClose,
  onOpenThread,
}: {
  open: boolean;
  threadId: number | null;
  onClose: () => void;
  onOpenThread: (id: number | null) => void;
}) {
  const t = useT();
  const [threads, setThreads] = useState<DmThread[]>([]);
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [peerName, setPeerName] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const loadThreads = () => {
    fetch(`${getApiUrl()}/chat/dms`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { threads: [] }))
      .then((data) => setThreads(Array.isArray(data.threads) ? data.threads : []))
      .catch(() => setThreads([]));
  };

  useEffect(() => {
    if (!open) return;
    loadThreads();
  }, [open]);

  useEffect(() => {
    if (!open || !threadId) {
      setMessages([]);
      return;
    }
    fetch(`${getApiUrl()}/chat/dms/${threadId}/messages`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        setPeerName(data.peer?.displayName || data.peer?.username || '');
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        fetch(`${getApiUrl()}/chat/dms/${threadId}/read`, { method: 'POST', headers: authHeaders() }).catch(() => {});
      })
      .catch(() => setError(t('community.network_error')));
  }, [open, threadId, t]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  if (!open) return null;

  const send = async () => {
    if (!threadId || !draft.trim()) return;
    setError('');
    const res = await fetch(`${getApiUrl()}/chat/dms/${threadId}/messages`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ content: draft.trim() }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.message || t('community.send_failed'));
      return;
    }
    setDraft('');
    setMessages((prev) => [...prev, data]);
    loadThreads();
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-end justify-center sm:items-center">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label={t('community.roster_close')} onClick={onClose} />
      <div className="relative z-10 flex h-[78dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[var(--separator)] bg-[var(--card)] sm:rounded-2xl">
        <div className="flex items-center gap-2 border-b border-[var(--separator)] px-3 py-2.5">
          {threadId ? (
            <button type="button" onClick={() => onOpenThread(null)} className="text-sm font-semibold text-[var(--primary)]">
              {t('community.dm_back')}
            </button>
          ) : null}
          <p className="min-w-0 flex-1 truncate text-sm font-bold text-[var(--text)]">
            {threadId ? peerName || t('community.dm_title') : t('community.dm_title')}
          </p>
          <button type="button" onClick={onClose} className="text-xs font-semibold text-[var(--text-muted)]">
            {t('community.roster_close')}
          </button>
        </div>
        {!threadId ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            {threads.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">{t('community.dm_empty')}</p>
            ) : (
              threads.map((thread) => (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => onOpenThread(thread.id)}
                  className="flex w-full items-start gap-2 border-b border-[var(--separator)] px-3 py-3 text-left hover:bg-[var(--fill-secondary)]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[var(--text)]">{thread.peer.displayName}</span>
                    <span className="block truncate text-xs text-[var(--text-muted)]">{thread.lastContent || t('community.dm_no_messages')}</span>
                  </span>
                  {thread.unread > 0 ? (
                    <span className="rounded-full bg-[var(--primary)] px-1.5 text-[11px] font-bold text-white">{thread.unread}</span>
                  ) : null}
                </button>
              ))
            )}
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
              {messages.map((message) => (
                <div key={message.id} className={`flex ${message.mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${message.mine ? 'bg-[var(--primary)] text-white' : 'bg-[var(--fill-secondary)] text-[var(--text)]'}`}>
                    <p className="whitespace-pre-wrap break-words">{message.content}</p>
                    {message.mine ? (
                      <p className="mt-1 text-[10px] opacity-80">{message.seen ? t('community.dm_seen') : t('community.dm_sent')}</p>
                    ) : null}
                  </div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
            {error ? <p className="px-3 text-xs text-[var(--destructive)]">{error}</p> : null}
            <form
              className="flex gap-2 border-t border-[var(--separator)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={500}
                placeholder={t('community.dm_placeholder')}
                className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <button type="submit" disabled={!draft.trim()} className="rounded-[var(--radius-sm)] bg-[var(--primary)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">
                {t('community.send')}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
