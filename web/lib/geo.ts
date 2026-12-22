/**
 * Country → locale / display-currency hints. Edge-safe (imported by middleware).
 * Hints only: they seed defaults and suggestions, never override an explicit user choice.
 */

/** Countries where French is official or the dominant second language online. */
export const FRANCOPHONE_COUNTRIES: ReadonlySet<string> = new Set([
  // West & Central Africa
  'CI', 'SN', 'CM', 'TG', 'BJ', 'BF', 'ML', 'NE', 'CD', 'CG', 'GA', 'GN',
  'TD', 'CF', 'GQ', 'MR',
  // East Africa & Indian Ocean
  'MG', 'DJ', 'KM', 'BI', 'RW', 'SC', 'MU', 'RE', 'YT',
  // Maghreb
  'MA', 'DZ', 'TN',
  // Europe
  'FR', 'BE', 'LU', 'MC', 'CH',
  // Americas & Pacific
  'HT', 'GP', 'MQ', 'GF', 'BL', 'MF', 'PM', 'NC', 'PF', 'WF', 'VU',
]);

const XOF_COUNTRIES = ['CI', 'SN', 'BJ', 'BF', 'ML', 'NE', 'TG', 'GW'];
const XAF_COUNTRIES = ['CM', 'CF', 'TD', 'CG', 'GA', 'GQ'];
const EUR_COUNTRIES = [
  'FR', 'BE', 'LU', 'MC', 'DE', 'ES', 'IT', 'NL', 'PT', 'IE', 'AT', 'FI', 'GR',
  'SK', 'SI', 'EE', 'LV', 'LT', 'CY', 'MT', 'HR', 'AD', 'SM', 'VA', 'ME', 'XK',
  'RE', 'YT', 'GP', 'MQ', 'GF', 'BL', 'MF', 'PM',
];

const COUNTRY_CURRENCY: Record<string, string> = {
  GH: 'GHS',
  NG: 'NGN',
  KE: 'KES',
  ZA: 'ZAR',
  US: 'USD',
  GB: 'GBP',
  ...Object.fromEntries(XOF_COUNTRIES.map((c) => [c, 'XOF'])),
  ...Object.fromEntries(XAF_COUNTRIES.map((c) => [c, 'XAF'])),
  ...Object.fromEntries(EUR_COUNTRIES.map((c) => [c, 'EUR'])),
};

/** Normalise a CDN country header; returns null for unknown / Tor / missing values. */
export function normalizeCountry(raw: string | null | undefined): string | null {
  const c = (raw || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(c) || c === 'XX' || c === 'T1') return null;
  return c;
}

/** Country code from CDN headers (Cloudflare first, then Vercel). */
export function countryFromHeaders(headers: Headers): string | null {
  return normalizeCountry(headers.get('cf-ipcountry') || headers.get('x-vercel-ip-country'));
}

export function isFrancophoneCountry(country: string | null | undefined): boolean {
  return !!country && FRANCOPHONE_COUNTRIES.has(country);
}

/**
 * Display currency for a known country.
 * Countries without a dedicated mapping default to USD (widely understood),
 * while an unknown/missing country returns null so the app stays on GHS.
 */
export function currencyForCountry(country: string | null | undefined): string | null {
  if (!country) return null;
  return COUNTRY_CURRENCY[country] ?? 'USD';
}

/** Region subtag from a BCP-47 tag, e.g. `fr-CI` → `CI`. */
export function regionFromLanguageTag(tag: string | null | undefined): string | null {
  if (!tag) return null;
  const parts = tag.replace(/_/g, '-').split('-');
  for (let i = 1; i < parts.length; i++) {
    if (/^[A-Za-z]{2}$/.test(parts[i])) return parts[i].toUpperCase();
  }
  return null;
}
