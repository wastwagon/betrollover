'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { trackEvent } from '@/lib/analytics';
import { isFrancophoneCountry } from '@/lib/geo';
import { browserPrefersFrench, fetchGeoCountry } from '@/lib/geo-client';

const DISMISSED_KEY = 'br_lang_banner_dismissed';
const LANG_COOKIE = 'br_language';

function hasLangCookie(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie.split(';').some((c) => c.trim().startsWith(`${LANG_COOKIE}=`));
}

/**
 * SEO-safe, non-blocking French language suggestion banner.
 * Never auto-redirects (preserves Googlebot / hreflang indexing); only appears
 * once to first-time visitors on English URLs whose geo-IP country or browser
 * language indicates French.
 */
export function LocaleSuggestionBanner({ geoSuggestFr = false }: { geoSuggestFr?: boolean }) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { lang, setLang } = useLanguage();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (lang !== 'en') {
      setVisible(false);
      return;
    }
    if (pathname.startsWith('/admin') || pathname.startsWith('/fr')) return;
    if (hasLangCookie()) return;
    try {
      if (localStorage.getItem(DISMISSED_KEY) === '1') return;
    } catch {
      // ignore storage errors
    }
    if (geoSuggestFr || browserPrefersFrench()) {
      setVisible(true);
      return;
    }
    let cancelled = false;
    void fetchGeoCountry().then((country) => {
      if (!cancelled && isFrancophoneCountry(country) && !hasLangCookie()) setVisible(true);
    });
    return () => { cancelled = true; };
  }, [lang, pathname, geoSuggestFr]);

  if (!visible) return null;

  const handleSwitchToFrench = () => {
    setVisible(false);
    setLang('fr');
    trackEvent('language_change', { from: 'en', to: 'fr', source: 'suggestion_banner' });
    const qs = typeof window !== 'undefined' ? window.location.search : '';
    const target = `/fr${pathname === '/' ? '' : pathname}${qs}`;
    router.push(target);
  };

  const handleDismiss = () => {
    setVisible(false);
    setLang('en');
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <aside
      role="region"
      aria-label="Suggestion de langue française"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-40 sm:max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--card)]/95 backdrop-blur-md shadow-xl px-4 py-3 flex items-center justify-between gap-3"
    >
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[var(--text)] leading-snug">
          🇫🇷 Voir BetRollover en français ?
        </p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleSwitchToFrench}
          className="px-3 py-1.5 rounded-sm bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          Français
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Rester en anglais"
          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-warm)] transition-colors cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    </aside>
  );
}
