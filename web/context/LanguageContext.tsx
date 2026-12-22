'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { TranslationKey } from '@/lib/translations/en';
import { localeFromPathname, localizeHref } from '@/lib/locale-path';

export type SupportedLanguage = 'en' | 'fr';

export interface Language {
  code: SupportedLanguage;
  label: string;
  flag: string;
  nativeLabel: string;
}

export const SUPPORTED_LANGUAGES: Language[] = [
  { code: 'en', label: 'English',  flag: '🇬🇧', nativeLabel: 'English' },
  { code: 'fr', label: 'French',   flag: '🇫🇷', nativeLabel: 'Français' },
];

const LANG_COOKIE = 'br_language';

/**
 * Module-level dictionary cache so each visitor only loads their active locale's
 * messages (seeded synchronously from SSR `initialMessages`). The other locale
 * is code-split and fetched on demand only if the user switches languages.
 */
const loadedMessages: Partial<Record<SupportedLanguage, Record<string, string>>> = {};

async function loadLocaleMessages(code: SupportedLanguage): Promise<Record<string, string>> {
  if (loadedMessages[code]) return loadedMessages[code]!;
  const mod =
    code === 'fr'
      ? await import('@/lib/translations/fr')
      : await import('@/lib/translations/en');
  loadedMessages[code] = mod.default;
  return mod.default;
}

interface LanguageContextValue {
  lang: SupportedLanguage;
  language: Language;
  languages: Language[];
  setLang: (code: SupportedLanguage) => void;
  /** Translate a key. Supports {variable} interpolation. */
  t: (key: TranslationKey | string, vars?: Record<string, string>) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  language: SUPPORTED_LANGUAGES[0],
  languages: SUPPORTED_LANGUAGES,
  setLang: () => {},
  t: (key) => String(key),
});

function readLangCookie(): string | null {
  try {
    const match = document.cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${LANG_COOKIE}=`));
    return match ? match.slice(LANG_COOKIE.length + 1) : null;
  } catch {
    return null;
  }
}

/** Write the br_language cookie so the value is visible to middleware on next request. */
function writeLangCookie(code: SupportedLanguage) {
  try {
    const maxAge = 365 * 24 * 60 * 60;
    document.cookie = `${LANG_COOKIE}=${code};path=/;max-age=${maxAge};samesite=lax`;
  } catch {}
}

export function LanguageProvider({
  children,
  initialLocale,
  initialMessages,
}: {
  children: ReactNode;
  /** Locale from the URL prefix (`x-locale`), not the language cookie. */
  initialLocale?: SupportedLanguage;
  /** Active locale dictionary passed from RootLayout SSR (avoids bundling both locales). */
  initialMessages?: Record<string, string>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const resolvedInitial: SupportedLanguage = initialLocale ?? 'en';

  // Direct entries (typed URL, app launch, edge-cached `/`) bypass the middleware's
  // same-origin redirect, so honour a saved French choice once on first load.
  useEffect(() => {
    const { pathname: path, search, hash } = window.location;
    if (localeFromPathname(path) !== 'en' || path.startsWith('/admin')) return;
    if (readLangCookie() !== 'fr') return;
    router.replace(localizeHref(`${path}${search}${hash}`, 'fr'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Seed module cache synchronously before first render so SSR and client hydration match 1:1.
  if (initialMessages && !loadedMessages[resolvedInitial]) {
    loadedMessages[resolvedInitial] = initialMessages;
  }

  const [lang, setLangState] = useState<SupportedLanguage>(resolvedInitial);
  const [messages, setMessages] = useState<Record<string, string>>(
    () => initialMessages ?? loadedMessages[resolvedInitial] ?? {},
  );

  // If RootLayout passes a new locale dictionary on soft navigation, sync immediately.
  useEffect(() => {
    if (initialLocale && initialMessages) {
      loadedMessages[initialLocale] = initialMessages;
      if (initialLocale === lang) {
        setMessages(initialMessages);
      }
    }
  }, [initialLocale, initialMessages, lang]);

  useEffect(() => {
    const fromUrl = localeFromPathname(pathname || '/');
    if (fromUrl !== lang) {
      writeLangCookie(fromUrl);
      const cached = loadedMessages[fromUrl];
      if (cached) {
        setMessages(cached);
        setLangState(fromUrl);
      } else {
        let cancelled = false;
        void loadLocaleMessages(fromUrl).then((dict) => {
          if (cancelled) return;
          setMessages(dict);
          setLangState(fromUrl);
        });
        return () => {
          cancelled = true;
        };
      }
    }
  }, [pathname, lang]);

  // The root layout persists across client navigations, so keep <html lang> in sync here.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((code: SupportedLanguage) => {
    writeLangCookie(code);
    // Also write localStorage for legacy/fallback compatibility
    try { localStorage.setItem(LANG_COOKIE, code); } catch {}
    const cached = loadedMessages[code];
    if (cached) {
      setMessages(cached);
      setLangState(code);
      return;
    }
    void loadLocaleMessages(code).then((dict) => {
      setMessages(dict);
      setLangState(code);
    });
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string>): string => {
      let str = messages[key] ?? loadedMessages.en?.[key] ?? key;
      if (vars) {
        Object.entries(vars).forEach(([k, v]) => {
          str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), v);
        });
      }
      return str;
    },
    [messages],
  );

  const language = SUPPORTED_LANGUAGES.find((l) => l.code === lang) ?? SUPPORTED_LANGUAGES[0];

  return (
    <LanguageContext.Provider value={{ lang, language, languages: SUPPORTED_LANGUAGES, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

/** Shorthand: returns just the `t` function */
export function useT() {
  return useContext(LanguageContext).t;
}
