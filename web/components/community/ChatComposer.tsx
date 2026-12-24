'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Input } from '@/components/ui/Input';
import { getApiUrl } from '@/lib/site-config';
import { useT } from '@/context/LanguageContext';
import {
  getActiveChatMentionQuery,
  insertChatMentionAtCursor,
} from '@/lib/chat-mentions';

export interface ChatMentionCandidate {
  username: string;
  displayName: string;
  avatar?: string | null;
  role?: string;
}

export function ChatComposer({
  value,
  onChange,
  onSend,
  placeholder,
  disabled,
  onlinePeople,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  placeholder: string;
  disabled?: boolean;
  onlinePeople: ChatMentionCandidate[];
}) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [remote, setRemote] = useState<ChatMentionCandidate[]>([]);
  const [cursor, setCursor] = useState(value.length);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const query = useMemo(() => getActiveChatMentionQuery(value, cursor), [value, cursor]);

  const suggestions = useMemo(() => {
    if (query === null) return [];
    const q = query.toLowerCase();
    const local = onlinePeople.filter((p) => {
      if (!q) return true;
      return p.username.toLowerCase().startsWith(q) || p.displayName.toLowerCase().includes(q);
    });
    const seen = new Set(local.map((p) => p.username.toLowerCase()));
    const extra = remote.filter((p) => !seen.has(p.username.toLowerCase()));
    return [...local, ...extra].slice(0, 8);
  }, [onlinePeople, query, remote]);

  useEffect(() => {
    setOpen(query !== null && suggestions.length > 0);
    setHighlight(0);
  }, [query, suggestions.length]);

  const searchRemote = useCallback((q: string) => {
    const token = localStorage.getItem('token');
    if (!token || q.length < 2) {
      setRemote([]);
      return;
    }
    fetch(`${getApiUrl()}/users/mentions/search?q=${encodeURIComponent(q)}&limit=8`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((data) => {
        const items = Array.isArray(data.items) ? data.items : [];
        setRemote(
          items.map((item: ChatMentionCandidate) => ({
            username: item.username,
            displayName: item.displayName || item.username,
            avatar: item.avatar ?? null,
          })),
        );
      })
      .catch(() => setRemote([]));
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (query === null || query.length < 2) {
      setRemote([]);
      return;
    }
    debounceRef.current = setTimeout(() => searchRemote(query), 180);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, searchRemote]);

  const applyMention = (username: string) => {
    const el = inputRef.current;
    const cursor = el?.selectionStart ?? value.length;
    const { nextText, nextCursor } = insertChatMentionAtCursor(value, cursor, username);
    onChange(nextText);
    setOpen(false);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  return (
    <div className="relative flex-1 min-w-0">
      {open ? (
        <ul
          className="absolute bottom-full left-0 right-0 mb-1 max-h-48 overflow-y-auto rounded-xl border border-[var(--separator)] bg-[var(--card)] z-20 py-1"
          role="listbox"
          aria-label={t('community.mention_suggestions')}
        >
          {suggestions.map((person, i) => (
            <li key={person.username} role="option" aria-selected={i === highlight}>
              <button
                type="button"
                className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 ${
                  i === highlight ? 'bg-[var(--primary-light)]' : 'hover:bg-[var(--fill-secondary)]'
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyMention(person.username);
                }}
              >
                <span className="font-semibold text-[var(--primary)]">@{person.username}</span>
                <span className="text-[var(--text-muted)] truncate">{person.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Input
        ref={inputRef}
        id="community-composer"
        type="text"
        value={value}
        disabled={disabled}
        onChange={(e) => {
          setCursor(e.target.selectionStart ?? e.target.value.length);
          onChange(e.target.value);
        }}
        onSelect={(e) => setCursor(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
        onKeyDown={(e) => {
          if (open && suggestions.length > 0) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHighlight((h) => (h + 1) % suggestions.length);
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
              return;
            }
            if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
              e.preventDefault();
              applyMention(suggestions[highlight].username);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
              return;
            }
          }
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSend();
          }
        }}
        placeholder={placeholder}
        maxLength={500}
        aria-autocomplete="list"
        aria-expanded={open}
      />
    </div>
  );
}
