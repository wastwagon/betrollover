'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import {
  CURRENCIES, Currency, getCurrencyByCode, formatAmount, formatGhs, formatWhole, isSupportedCurrency,
  sanitizeRates, FALLBACK_RATES, RATES_CACHE_KEY, RATES_CACHE_TIME_KEY,
  RATES_CACHE_TTL, PREFERRED_CURRENCY_KEY, AUTO_CURRENCY_KEY, BASE_CURRENCY,
} from '@/lib/currency';
import { currencyForCountry } from '@/lib/geo';
import { browserRegion, fetchGeoCountry } from '@/lib/geo-client';
import { useLanguage } from '@/context/LanguageContext';

/** How the active currency was chosen. */
export type CurrencySource = 'default' | 'geo' | 'manual';

interface CurrencyContextValue {
  /** Currently selected currency */
  currency: Currency;
  /** All supported currencies */
  currencies: Currency[];
  /** Change user's preferred currency (persisted, overrides geo detection) */
  setCurrencyCode: (code: string) => void;
  /** Whether the currency is the default, geo-detected, or picked by the user */
  source: CurrencySource;
  /** Live exchange rates (GHS base) */
  rates: Record<string, number>;
  /** Format a GHS amount in the selected currency */
  format: (ghs: number, opts?: { showOriginal?: boolean }) => { primary: string; original?: string };
  /** Format an amount in GHS (actual charge / credit), localized for the active language */
  formatGhs: (ghs: number) => string;
  /** Whole-number display in the selected currency (illustrative figures) */
  formatWhole: (ghs: number) => string;
  /** True while fetching rates for the first time */
  loading: boolean;
}

const CurrencyContext = createContext<CurrencyContextValue>({
  currency: CURRENCIES[0],
  currencies: CURRENCIES,
  setCurrencyCode: () => {},
  source: 'default',
  rates: FALLBACK_RATES,
  format: (ghs) => ({ primary: formatGhs(ghs) }),
  formatGhs: (ghs) => formatGhs(ghs),
  formatWhole: (ghs) => formatWhole(ghs, BASE_CURRENCY, FALLBACK_RATES),
  loading: false,
});

function readCachedRates(): { rates: Record<string, number>; fresh: boolean } | null {
  try {
    const raw = localStorage.getItem(RATES_CACHE_KEY);
    const time = Number(localStorage.getItem(RATES_CACHE_TIME_KEY));
    const rates = raw ? sanitizeRates(JSON.parse(raw)) : null;
    if (!rates) return null;
    return { rates: { ...FALLBACK_RATES, ...rates }, fresh: Date.now() - time < RATES_CACHE_TTL };
  } catch {
    return null;
  }
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const { lang } = useLanguage();
  const [currencyCode, setCurrencyCodeState] = useState(BASE_CURRENCY);
  const [source, setSource] = useState<CurrencySource>('default');
  const [rates, setRates] = useState<Record<string, number>>(FALLBACK_RATES);
  const [loading, setLoading] = useState(true);

  // Currency: explicit preference > stored geo default > fresh geo / browser-region lookup.
  useEffect(() => {
    let cancelled = false;
    try {
      const saved = localStorage.getItem(PREFERRED_CURRENCY_KEY);
      if (isSupportedCurrency(saved)) {
        setCurrencyCodeState(saved);
        setSource('manual');
        return;
      }
      const auto = localStorage.getItem(AUTO_CURRENCY_KEY);
      if (isSupportedCurrency(auto)) {
        setCurrencyCodeState(auto);
        setSource('geo');
        return;
      }
    } catch {}

    void fetchGeoCountry().then((country) => {
      if (cancelled) return;
      const detected = currencyForCountry(country ?? browserRegion());
      if (!isSupportedCurrency(detected)) return;
      // Only an IP-based country is reliable enough to remember across sessions.
      if (country) {
        try { localStorage.setItem(AUTO_CURRENCY_KEY, detected); } catch {}
      }
      setCurrencyCodeState(detected);
      setSource('geo');
    });
    return () => { cancelled = true; };
  }, []);

  // Rates: fresh cache > /api/fx > stale cache > built-in fallback.
  useEffect(() => {
    const cached = readCachedRates();
    if (cached) setRates(cached.rates);
    if (cached?.fresh) {
      setLoading(false);
      return;
    }

    fetch('/api/fx')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const fresh = sanitizeRates(data?.rates);
        if (!fresh) return;
        setRates({ ...FALLBACK_RATES, ...fresh });
        if (data?.source === 'live') {
          try {
            localStorage.setItem(RATES_CACHE_KEY, JSON.stringify(fresh));
            localStorage.setItem(RATES_CACHE_TIME_KEY, String(Date.now()));
          } catch {}
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const setCurrencyCode = useCallback((code: string) => {
    if (!isSupportedCurrency(code)) return;
    setCurrencyCodeState(code);
    setSource('manual');
    try { localStorage.setItem(PREFERRED_CURRENCY_KEY, code); } catch {}
  }, []);

  const format = useCallback(
    (ghs: number, opts?: { showOriginal?: boolean }) =>
      formatAmount(ghs, currencyCode, rates, { ...opts, lang }),
    [currencyCode, rates, lang],
  );

  const formatGhsLocalized = useCallback((ghs: number) => formatGhs(ghs, lang), [lang]);
  const formatWholeLocalized = useCallback(
    (ghs: number) => formatWhole(ghs, currencyCode, rates, lang),
    [currencyCode, rates, lang],
  );

  const value: CurrencyContextValue = {
    currency: getCurrencyByCode(currencyCode),
    currencies: CURRENCIES,
    setCurrencyCode,
    source,
    rates,
    format,
    formatGhs: formatGhsLocalized,
    formatWhole: formatWholeLocalized,
    loading,
  };

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency() {
  return useContext(CurrencyContext);
}
