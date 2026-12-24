'use client';

import Link from 'next/link';
import { useT } from '@/context/LanguageContext';

export interface PersonCardData {
  id: number;
  username: string;
  displayName: string;
  role: string;
  avatar?: string | null;
  bio?: string | null;
  countryCode?: string | null;
  flagEmoji?: string | null;
  online?: boolean;
  inRoom?: boolean;
  lastSeen?: string | null;
  isFollowing?: boolean;
}

export function PersonCard({
  person,
  mine,
  canMessage,
  followBusy,
  onClose,
  onMention,
  onMessage,
  onFollow,
}: {
  person: PersonCardData;
  mine: boolean;
  canMessage: boolean;
  followBusy?: boolean;
  onClose: () => void;
  onMention: () => void;
  onMessage: () => void;
  onFollow?: () => void;
}) {
  const t = useT();
  const status = person.inRoom
    ? t('community.online_here')
    : person.online
      ? t('community.online_site')
      : person.lastSeen
        ? t('community.last_active', { time: new Date(person.lastSeen).toLocaleString() })
        : t('community.offline');

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={person.displayName}>
      <button type="button" className="absolute inset-0 bg-black/40" aria-label={t('community.roster_close')} onClick={onClose} />
      <div className="relative z-10 w-full max-w-sm rounded-t-2xl border border-[var(--separator)] bg-[var(--card)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="flex items-start gap-3">
          {person.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={person.avatar} alt="" className="h-12 w-12 rounded-full object-cover" />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--primary)] text-lg font-bold text-white">
              {(person.displayName || person.username)[0]?.toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-bold text-[var(--text)]">
              {person.displayName}
              {person.flagEmoji ? ` ${person.flagEmoji}` : ''}
            </p>
            <p className="truncate text-sm text-[var(--text-muted)]">@{person.username}</p>
            <p className="mt-1 text-xs text-[var(--text-tertiary)]">{status}</p>
          </div>
          <button type="button" onClick={onClose} className="text-xs font-semibold text-[var(--text-muted)]">
            {t('community.roster_close')}
          </button>
        </div>
        {person.bio ? <p className="mt-3 text-sm leading-relaxed text-[var(--text)]">{person.bio}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {!mine ? (
            <button
              type="button"
              onClick={onMention}
              className="rounded-[var(--radius-sm)] bg-[var(--primary)] px-3 py-1.5 text-sm font-semibold text-white"
            >
              {t('community.online_mention')}
            </button>
          ) : null}
          {!mine && canMessage ? (
            <button
              type="button"
              onClick={onMessage}
              className="rounded-[var(--radius-sm)] border border-[var(--separator)] px-3 py-1.5 text-sm font-semibold text-[var(--text)]"
            >
              {t('community.message_person')}
            </button>
          ) : null}
          {person.role === 'tipster' && onFollow && !mine ? (
            <button
              type="button"
              disabled={followBusy}
              onClick={onFollow}
              className="rounded-[var(--radius-sm)] border border-[var(--separator)] px-3 py-1.5 text-sm font-semibold text-[var(--text)] disabled:opacity-50"
            >
              {person.isFollowing ? t('community.unfollow') : t('community.follow')}
            </button>
          ) : null}
          {person.role === 'tipster' ? (
            <Link
              href={`/tipsters/${encodeURIComponent(person.username)}`}
              className="rounded-[var(--radius-sm)] px-3 py-1.5 text-sm font-semibold text-[var(--primary)]"
            >
              {t('community.online_profile')}
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}
