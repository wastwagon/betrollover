'use client';

import { normalizeCountry, regionFromLanguageTag } from '@/lib/geo';

const SESSION_KEY = 'br_geo_country';

let pending: Promise<string | null> | null = null;

/** Visitor country from `/api/geo`, memoised per tab session. Null when unknown. */
export function fetchGeoCountry(): Promise<string | null> {
  if (pending) return pending;
  try {
    const cached = sessionStorage.getItem(SESSION_KEY);
    if (cached !== null) {
      pending = Promise.resolve(normalizeCountry(cached));
      return pending;
    }
  } catch {}
  pending = fetch('/api/geo', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => normalizeCountry(d?.country))
    .catch(() => null)
    .then((country) => {
      try { sessionStorage.setItem(SESSION_KEY, country ?? ''); } catch {}
      return country;
    });
  return pending;
}

/**
 * First region found in the browser's language list, e.g. `fr-SN` → `SN`.
 * English tags are skipped: devices across Africa commonly ship as `en-US` / `en-GB`,
 * so their region says nothing about where the visitor is.
 */
export function browserRegion(): string | null {
  if (typeof navigator === 'undefined') return null;
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of langs) {
    if (typeof l !== 'string' || l.toLowerCase().startsWith('en')) continue;
    const region = regionFromLanguageTag(l);
    if (region) return region;
  }
  return null;
}

export function browserPrefersFrench(): boolean {
  if (typeof navigator === 'undefined') return false;
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  return langs.some((l) => typeof l === 'string' && l.toLowerCase().startsWith('fr'));
}
