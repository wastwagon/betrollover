'use client';

import { useMemo, useState } from 'react';
import { useT } from '@/context/LanguageContext';

export interface OnlinePerson {
  id: number;
  username: string;
  displayName: string;
  role: string;
  avatar?: string | null;
  countryCode?: string | null;
  flagEmoji?: string | null;
  inRoom: boolean;
  lastSeen?: string | null;
}

function PersonAvatar({ person }: { person: OnlinePerson }) {
  const initials = (person.displayName || person.username || '?')[0].toUpperCase();
  if (person.avatar) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={person.avatar}
        alt=""
        width={32}
        height={32}
        className="h-8 w-8 rounded-full object-cover shrink-0 bg-[var(--fill-secondary)]"
      />
    );
  }
  return (
    <div
      className="h-8 w-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
      style={{
        background:
          person.role === 'admin'
            ? 'var(--destructive)'
            : person.role === 'tipster'
              ? 'var(--primary)'
              : 'var(--text-muted)',
      }}
    >
      {initials}
    </div>
  );
}

function RoleBadge({ role }: { role: string }) {
  const t = useT();
  if (role === 'admin') {
    return <span className="px-1 py-0.5 text-[10px] bg-[var(--destructive)] text-white rounded font-bold">{t('community.badge_admin')}</span>;
  }
  if (role === 'tipster') {
    return <span className="px-1 py-0.5 text-[10px] bg-[var(--primary)] text-white rounded font-bold">✓ {t('community.badge_tipster')}</span>;
  }
  return null;
}

export function OnlineRoster({
  people,
  totalOnline,
  truncated,
  currentUserId,
  showOnline,
  unreadMessages,
  onQuery,
  onLoadMore,
  onMention,
  onOpenPerson,
  onToggleVisibility,
  onOpenMessages,
  onClose,
}: {
  people: OnlinePerson[];
  totalOnline: number;
  truncated?: boolean;
  currentUserId?: number | null;
  showOnline?: boolean | null;
  unreadMessages?: number;
  onQuery?: (query: string) => void;
  onLoadMore?: () => void;
  onMention: (person: OnlinePerson) => void;
  onOpenPerson?: (person: OnlinePerson) => void;
  onToggleVisibility?: () => void;
  onOpenMessages?: () => void;
  onClose?: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    if (onQuery) return people;
    const q = query.trim().toLowerCase();
    if (!q) return people;
    return people.filter(
      (p) => p.username.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q),
    );
  }, [people, query, onQuery]);

  const inRoom = filtered.filter((p) => p.inRoom);
  const elsewhere = filtered.filter((p) => !p.inRoom);

  const renderGroup = (title: string, rows: OnlinePerson[]) => {
    if (rows.length === 0) return null;
    return (
      <div className="space-y-1">
        <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
          {title} · {rows.length}
        </p>
        {rows.map((person) => {
          const mine = currentUserId != null && person.id === currentUserId;
          return (
            <div
              key={person.id}
              className="flex items-center gap-2 rounded-[var(--radius-sm)] px-1.5 py-1.5 hover:bg-[var(--fill-secondary)]"
            >
              <span className="relative shrink-0">
                <PersonAvatar person={person} />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--card)] ${
                    person.inRoom ? 'bg-[var(--success)]' : 'bg-[var(--text-tertiary)]'
                  }`}
                  title={person.inRoom ? t('community.online_here') : t('community.online_site')}
                />
              </span>
              <button
                type="button"
                onClick={() => (onOpenPerson ? onOpenPerson(person) : onMention(person))}
                className="min-w-0 flex-1 text-left"
                aria-label={t('community.online_open_user', { name: person.displayName })}
              >
                <span className="flex items-center gap-1 min-w-0">
                  <span className="truncate text-sm font-semibold text-[var(--text)]">
                    {person.displayName}
                    {mine ? ` · ${t('community.online_you')}` : ''}
                  </span>
                  {person.flagEmoji ? <span className="text-sm leading-none">{person.flagEmoji}</span> : null}
                </span>
                <span className="flex items-center gap-1 min-w-0">
                  <span className="truncate text-xs text-[var(--text-muted)]">@{person.username}</span>
                  <RoleBadge role={person.role} />
                </span>
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--card)]">
      <div className="flex items-center gap-2 border-b border-[var(--separator)] px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[var(--text)]">{t('community.online_title')}</p>
          <p className="text-xs text-[var(--text-muted)]">
            {totalOnline === 1
              ? t('community.users_online', { count: '1' })
              : t('community.users_online_plural', { count: String(totalOnline) })}
          </p>
        </div>
        {onOpenMessages ? (
          <button
            type="button"
            onClick={onOpenMessages}
            className="relative rounded-[var(--radius-xs)] px-2 py-1 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--fill-secondary)]"
          >
            {t('community.dm_title')}
            {unreadMessages ? (
              <span className="ml-1 rounded-full bg-[var(--primary)] px-1.5 text-[10px] text-white">{unreadMessages}</span>
            ) : null}
          </button>
        ) : null}
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="rounded-[var(--radius-xs)] px-2 py-1 text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--fill-secondary)]"
          >
            {t('community.roster_close')}
          </button>
        ) : null}
      </div>
      {onToggleVisibility && showOnline != null ? (
        <label className="mx-3 mt-2 flex items-center justify-between gap-2 rounded-[var(--radius-sm)] bg-[var(--fill-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
          <span>{t('community.show_online')}</span>
          <input
            type="checkbox"
            checked={showOnline}
            onChange={onToggleVisibility}
            className="h-4 w-4 accent-[var(--primary)]"
          />
        </label>
      ) : null}
      <div className="px-3 py-2">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            onQuery?.(e.target.value);
          }}
          placeholder={t('community.online_search')}
          className="w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-sm text-[var(--text)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
        />
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2 pb-3">
        {people.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-[var(--text-muted)]">{t('community.online_empty')}</p>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-[var(--text-muted)]">{t('community.no_online_match')}</p>
        ) : (
          <>
            {renderGroup(t('community.online_in_room'), inRoom)}
            {renderGroup(t('community.online_elsewhere'), elsewhere)}
            {truncated ? (
              onLoadMore ? (
                <button type="button" onClick={onLoadMore} className="px-2 text-xs font-semibold text-[var(--primary)]">
                  {t('community.online_load_more')}
                </button>
              ) : (
                <p className="px-2 text-xs text-[var(--text-tertiary)]">{t('community.online_more')}</p>
              )
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
