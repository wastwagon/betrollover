/**
 * Currency support for BetRollover.
 * Base currency is GHS (Ghana Cedi). All other currencies are for user reference only.
 * Transactions, wallets, and escrow always operate in GHS.
 */

import type { SupportedLanguage } from '@/context/LanguageContext';
import { intlLocaleForLanguage } from '@/lib/intl-locale';

export interface Currency {
  code: string;
  symbol: string;
  name: string;
  flag: string;
  /** Where the symbol sits relative to the number. Defaults to `prefix`. */
  symbolPosition?: 'prefix' | 'suffix';
  /** Currencies with no minor unit in everyday use (always shown without decimals). */
  zeroDecimal?: boolean;
}

export const BASE_CURRENCY = 'GHS';

export const CURRENCIES: Currency[] = [
  { code: 'GHS', symbol: 'GHS ', name: 'Ghana Cedi',               flag: '🇬🇭' },
  { code: 'NGN', symbol: '₦',    name: 'Nigerian Naira',           flag: '🇳🇬' },
  { code: 'KES', symbol: 'KSh ', name: 'Kenyan Shilling',          flag: '🇰🇪' },
  { code: 'ZAR', symbol: 'R',    name: 'South African Rand',       flag: '🇿🇦' },
  { code: 'XOF', symbol: 'FCFA', name: 'West African CFA Franc',   flag: '🌍', symbolPosition: 'suffix', zeroDecimal: true },
  { code: 'XAF', symbol: 'FCFA', name: 'Central African CFA Franc', flag: '🌍', symbolPosition: 'suffix', zeroDecimal: true },
  { code: 'USD', symbol: '$',    name: 'US Dollar',                flag: '🇺🇸' },
  { code: 'GBP', symbol: '£',    name: 'British Pound',            flag: '🇬🇧' },
  { code: 'EUR', symbol: '€',    name: 'Euro',                     flag: '🇪🇺' },
];

/** Approximate fallback rates (GHS base, Dec 2026) — used if the rates API is unavailable */
export const FALLBACK_RATES: Record<string, number> = {
  GHS: 1,
  NGN: 115,
  KES: 10.8,
  ZAR: 1.47,
  XOF: 50.8,
  XAF: 50.8,
  USD: 0.083,
  GBP: 0.065,
  EUR: 0.077,
};

export const RATES_CACHE_KEY = 'br_exchangeRates';
export const RATES_CACHE_TIME_KEY = 'br_exchangeRatesTime';
export const RATES_CACHE_TTL = 60 * 60 * 1000; // 1 hour
export const PREFERRED_CURRENCY_KEY = 'br_preferredCurrency';
/** Geo-detected default; separate from PREFERRED_CURRENCY_KEY so an explicit pick always wins. */
export const AUTO_CURRENCY_KEY = 'br_autoCurrency';

export function isSupportedCurrency(code: string | null | undefined): code is string {
  return !!code && CURRENCIES.some((c) => c.code === code);
}

export function getCurrencyByCode(code: string): Currency {
  return CURRENCIES.find((c) => c.code === code) ?? CURRENCIES[0];
}

/**
 * Keep only supported, finite, positive rates from an untrusted payload.
 * Returns null when nothing usable is present.
 */
export function sanitizeRates(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Record<string, number> = {};
  for (const { code } of CURRENCIES) {
    const v = Number((raw as Record<string, unknown>)[code]);
    if (Number.isFinite(v) && v > 0) out[code] = v;
  }
  out[BASE_CURRENCY] = 1;
  return Object.keys(out).length > 1 ? out : null;
}

export function formatMoney(
  value: number,
  currency: Currency,
  lang: SupportedLanguage = 'en',
  decimals = 2,
): string {
  const n = Number.isFinite(value) ? value : 0;
  const digits = currency.zeroDecimal ? 0 : decimals;
  const num = new Intl.NumberFormat(intlLocaleForLanguage(lang), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
  // French convention places the symbol after the amount (e.g. `1,50 €`).
  return currency.symbolPosition === 'suffix' || lang === 'fr'
    ? `${num}\u00a0${currency.symbol.trim()}`
    : `${currency.symbol}${num}`;
}

/** Format an amount in GHS — use for anything the user is actually charged or credited. */
export function formatGhs(ghs: number, lang: SupportedLanguage = 'en'): string {
  return formatMoney(Number(ghs), getCurrencyByCode(BASE_CURRENCY), lang, 2);
}

/** Whole-number display (e.g. illustrative stake ladders) in the target currency. */
export function formatWhole(
  ghs: number,
  targetCode: string,
  rates: Record<string, number>,
  lang: SupportedLanguage = 'en',
): string {
  const n = Number(ghs);
  const val = Number.isFinite(n) ? n : 0;
  const rate = targetCode === BASE_CURRENCY ? 1 : rates[targetCode];
  if (!(rate > 0)) return formatMoney(val, getCurrencyByCode(BASE_CURRENCY), lang, 0);
  return formatMoney(val * rate, getCurrencyByCode(targetCode), lang, 0);
}

export function formatAmount(
  ghs: number,
  targetCode: string,
  rates: Record<string, number>,
  opts: { showOriginal?: boolean; lang?: SupportedLanguage } = {},
): { primary: string; original?: string } {
  const lang = opts.lang ?? 'en';
  const n = Number(ghs);
  const val = Number.isFinite(n) ? n : 0;
  const rate = rates[targetCode];

  if (targetCode === BASE_CURRENCY || !(rate > 0)) {
    return { primary: formatGhs(val, lang) };
  }

  const converted = val * rate;
  return {
    primary: formatMoney(converted, getCurrencyByCode(targetCode), lang, converted >= 100 ? 0 : 2),
    original: opts.showOriginal ? formatGhs(val, lang) : undefined,
  };
}
