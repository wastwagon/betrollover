'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/context/LanguageContext';
import {
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  applyThemePreference,
  readThemePreference,
  resolveTheme,
  type ThemePreference,
} from '@/lib/theme';

/**
 * Keeps the page in step with the OS while the preference is "System",
 * and with other open tabs when the preference changes. Renders nothing.
 */
export function ThemeSync() {
  useEffect(() => {
    let mq: MediaQueryList | null = null;

    const reapply = () => {
      const preference = readThemePreference();
      if (preference === 'system') {
        document.documentElement.setAttribute('data-theme', resolveTheme('system'));
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === THEME_STORAGE_KEY) {
        const preference = readThemePreference();
        document.documentElement.setAttribute('data-theme', resolveTheme(preference));
      }
    };

    try {
      mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', reapply);
    } catch {
      /* matchMedia unavailable: stay on the current theme */
    }
    window.addEventListener('storage', onStorage);

    return () => {
      try {
        mq?.removeEventListener('change', reapply);
      } catch {
        /* ignore */
      }
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return null;
}

const OPTION_VALUES: ThemePreference[] = ['system', 'light', 'dark'];

/** Segmented System / Light / Dark control. Used on Profile and inside account menus. */
export function ThemeToggle({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  const t = useT();
  const [preference, setPreference] = useState<ThemePreference>('system');
  const labelFor: Record<ThemePreference, string> = {
    system: t('profile.theme_system'),
    light: t('profile.theme_light'),
    dark: t('profile.theme_dark'),
  };
  const hintFor: Record<ThemePreference, string> = {
    system: t('profile.theme_system_hint'),
    light: t('profile.theme_light_hint'),
    dark: t('profile.theme_dark_hint'),
  };

  useEffect(() => {
    const sync = () => setPreference(readThemePreference());
    sync();
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, sync);
  }, []);

  return (
    <div className={className}>
      <div
        role="radiogroup"
        aria-label={t('profile.appearance')}
        className="grid grid-cols-3 gap-1 rounded-[var(--radius)] bg-[var(--fill-secondary)] p-1"
      >
        {OPTION_VALUES.map((value) => {
          const active = preference === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                applyThemePreference(value);
                setPreference(value);
              }}
              className={`${compact ? 'min-h-[34px] text-xs px-1.5' : 'min-h-[44px] text-sm px-2'} rounded-[calc(var(--radius)-4px)] font-semibold transition-colors ${
                active
                  ? 'bg-[var(--card)] text-[var(--text)] shadow-card'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {labelFor[value]}
            </button>
          );
        })}
      </div>
      {!compact ? <p className="mt-2 text-xs text-[var(--text-muted)]">{hintFor[preference]}</p> : null}
    </div>
  );
}
