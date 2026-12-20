/**
 * Site configuration for SEO, canonical URLs, and Open Graph.
 * Uses NEXT_PUBLIC_APP_URL in production; falls back to localhost for dev.
 * Ghana-based; global audience standard.
 */
import { isFootballOnlyDiscovery } from '@/lib/football-only-discovery';
import { isFreeVipEnabled } from '@/lib/free-vip';

export const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:6002';

/** Base URL of the API (no path). Use for building upload/avatar URLs. */
function alignLoopbackHost(apiBase: string): string {
  if (typeof window === 'undefined' || !/^https?:\/\//i.test(apiBase)) return apiBase;
  try {
    const api = new URL(apiBase);
    const pageHost = window.location.hostname;
    const loopback = new Set(['localhost', '127.0.0.1', '::1']);
    if (loopback.has(api.hostname) && loopback.has(pageHost) && api.hostname !== pageHost) {
      api.hostname = pageHost;
      return api.origin;
    }
  } catch {
    return apiBase;
  }
  return apiBase;
}

export const getApiBaseUrl = (): string => {
  const base =
    typeof window !== 'undefined'
      ? (process.env.NEXT_PUBLIC_API_URL || '/api/backend')
      : (process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:6001');
  return alignLoopbackHost(base.replace(/\/$/, ''));
};

/** API base URL including /api/v1. Use for all API fetch calls. */
export const getApiUrl = (): string => {
  // Strip a trailing /api/v1 so misconfigured NEXT_PUBLIC_API_URL does not double-prefix.
  const baseClean = getApiBaseUrl().replace(/\/api\/v1\/?$/, '');
  if (baseClean === '/api/backend') return baseClean;
  return `${baseClean}/api/v1`;
};

export const SITE_NAME = 'BetRollover';

/** Validated GTM container ID for `GoogleTagManager` / noscript iframe. */
export function getGtmContainerId(): string | null {
  const id = process.env.NEXT_PUBLIC_GTM_ID?.trim() || '';
  if (!id || !/^GTM-[A-Z0-9]+$/i.test(id)) return null;
  return id;
}

/** Validated GA4 Measurement ID for direct gtag (fallback when GTM is not used). */
export function getGaMeasurementId(): string | null {
  const id = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || '';
  if (!id || !/^G-[A-Z0-9]+$/i.test(id)) return null;
  return id;
}

/** Telegram @handle (no @) — live support & advertising CTAs. Override with NEXT_PUBLIC_TELEGRAM_ADS_HANDLE. */
export const TELEGRAM_ADS_HANDLE = process.env.NEXT_PUBLIC_TELEGRAM_ADS_HANDLE || 'betrollovertips';
export const TELEGRAM_ADS_URL = `https://t.me/${TELEGRAM_ADS_HANDLE}`;

/** Google Play listing (OceanCyber Android app). Override with NEXT_PUBLIC_PLAY_STORE_URL. */
export const ANDROID_PACKAGE_NAME =
  process.env.NEXT_PUBLIC_ANDROID_PACKAGE_NAME?.trim() || 'com.betrollover.app';
export const PLAY_STORE_URL =
  process.env.NEXT_PUBLIC_PLAY_STORE_URL?.trim() ||
  `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE_NAME}`;

/** Optional App Store URL when the iOS listing is live. Empty = hide App Store CTA. */
export const APP_STORE_URL = process.env.NEXT_PUBLIC_APP_STORE_URL?.trim() || '';

const SITE_DESCRIPTION_FOOTBALL = isFreeVipEnabled()
  ? 'Ghana tipster marketplace for football. Free VIP tips daily from our in-house desks. Paid marketplace picks refund to your wallet if they lose. Free 7-Day Rollover when signed in. Not a bookmaker. 18+.'
  : 'Ghana tipster marketplace for football. Paid marketplace picks refund to your wallet if they lose. VIP plans have a separate refund rule. Free 7-Day Rollover when signed in. Not a bookmaker. 18+.';

const SITE_DESCRIPTION_MULTISPORT = isFreeVipEnabled()
  ? 'Ghana tipster marketplace. Free VIP tips daily from our in-house desks. Paid marketplace picks refund if they lose. Football first, more sports when available. Not a bookmaker. 18+.'
  : 'Ghana tipster marketplace. Paid marketplace picks refund if they lose; VIP plans have a separate refund rule. Football first, more sports when available. Free signed-in tools plus VIP. Not a bookmaker. 18+.';

export const SITE_DESCRIPTION = isFootballOnlyDiscovery()
  ? SITE_DESCRIPTION_FOOTBALL
  : SITE_DESCRIPTION_MULTISPORT;

/** Page title without the brand — root layout template appends `| BetRollover`. */
export const SITE_TITLE_CORE = isFootballOnlyDiscovery()
  ? 'Football Tipster Marketplace — Purchase-Protected Picks'
  : 'Tipster Marketplace — Purchase-Protected Picks';

export const SITE_DEFAULT_TITLE = `${SITE_TITLE_CORE} — ${SITE_NAME}`;

/**
 * Keyword themes we can honestly rank for (owned product language).
 * No buy-intent phrases (“buy tips”, “buy predictions”, “buy sure tips”).
 * No competitor hype (“win bigger”, “sure tips”, “best tipsters”).
 */
const SITE_KEYWORDS_FOOTBALL = [
  'football tipster marketplace Ghana',
  'purchase-protected football tips',
  'refund if paid football tip loses',
  'tipster wallet refund Ghana',
  'free 7-day football rollover',
  ...(isFreeVipEnabled()
    ? ['free VIP football tips', 'Match Winner Tips free VIP']
    : ['Match Winner Tips VIP', '1X2 tipster subscription']),
  'football tipster ROI leaderboard',
  'verified football tipster track record',
  'free Acca generator signed in',
  'football tipster subscription Africa',
  'public tipster win rate ROI',
  'Nigeria football tipster marketplace',
  'Kenya football tips refund',
  'South Africa football tipsters',
  'two fold football tips educational',
  'not a bookmaker tipster platform',
  'football tips today Ghana',
];

const SITE_KEYWORDS_MULTISPORT = [
  'tipster marketplace Ghana',
  'purchase-protected sports tips',
  'refund if paid tip loses wallet',
  'football tipster marketplace Africa',
  'verified tipster track record',
  'tipster ROI leaderboard',
  isFreeVipEnabled() ? 'free VIP tips' : 'VIP tipster subscription',
  'free sports tips signed in',
  'accumulator tips educational',
  'Nigeria tipster marketplace',
  'Kenya football tipsters',
  'South Africa sports tips',
  'not a bookmaker tipster platform',
];

/** SEO keywords — football-only when discovery flag is on. */
export const SITE_KEYWORDS = isFootballOnlyDiscovery()
  ? SITE_KEYWORDS_FOOTBALL
  : SITE_KEYWORDS_MULTISPORT;

export type UrlLocale = 'en' | 'fr';

const origin = () => SITE_URL.replace(/\/$/, '');

/** Absolute URL for a path in English (unprefixed) or French (`/fr/...`). */
export function localizedUrl(path = '', locale: UrlLocale = 'en'): string {
  const normalPath = path ? (path.startsWith('/') ? path : `/${path}`) : '/';
  if (locale === 'fr') {
    return `${origin()}/fr${normalPath === '/' ? '' : normalPath}`;
  }
  return normalPath === '/' ? origin() : `${origin()}${normalPath}`;
}

/**
 * Canonical + hreflang for a clean path (no query string).
 * utm_source / utm_medium / utm_campaign must never appear on canonicals.
 */
export function seoAlternates(path: string, locale: UrlLocale) {
  const clean = (path || '/').split('?')[0].split('#')[0] || '/';
  return {
    canonical: localizedUrl(clean, locale),
    languages: getAlternates(clean),
  };
}

/** Build avatar URL.
 *  - /avatars/*.png  → served from Next.js public directory (no proxy needed)
 *  - /uploads/avatars/* → user-uploaded files stored on the backend, proxied via resize API
 *  - http/https → returned as-is
 */
export function getAvatarUrl(avatarPath: string | null | undefined, size = 96): string | null {
  if (!avatarPath) return null;
  if (avatarPath.startsWith('http')) return avatarPath;
  const path = avatarPath.startsWith('/') ? avatarPath : `/${avatarPath}`;
  // AI tipster avatars live in /public/avatars/ — serve directly, Next.js optimises via <Image>
  if (path.startsWith('/avatars/') && !path.startsWith('/avatars/resize')) {
    return path;
  }
  // User-uploaded avatars live on the backend — route through resize proxy
  if (path.startsWith('/uploads/avatars/')) {
    const base = getApiBaseUrl();
    if (base === '/api/backend') {
      return `/api/avatars/resize?path=${encodeURIComponent(path)}&size=${size}`;
    }
    return `${base}/avatars/resize?path=${encodeURIComponent(path)}&size=${size}`;
  }
  return `${getApiBaseUrl()}${path}`;
}

/**
 * Google OAuth avatars (lh3.googleusercontent.com, etc.): Next.js /_next/image
 * fetches server-side; Google often blocks or rejects those requests → 400 in the browser.
 * Use unoptimized on next/image so the browser loads the URL directly.
 */
export function shouldUnoptimizeGoogleAvatar(src: string | null | undefined): boolean {
  if (!src || typeof src !== 'string') return false;
  return /googleusercontent\.com/i.test(src);
}

/** Hosts in next.config.js `images.remotePatterns` that should be resized to AVIF/WebP. */
const OPTIMIZED_IMAGE_HOSTS = new Set([
  'media.api-sports.io',
  'api.betrollover.com',
  'betrollover.com',
]);

/**
 * Remote logos and player photos stay on the raw URL unless the host is allowed
 * through the image optimizer. Unknown hosts and Google avatars stay direct.
 */
export function shouldUnoptimizeRemoteImage(src: string | null | undefined): boolean {
  if (!src || typeof src !== 'string') return true;
  if (src.startsWith('/')) return false;
  if (shouldUnoptimizeGoogleAvatar(src)) return true;
  try {
    return !OPTIMIZED_IMAGE_HOSTS.has(new URL(src).hostname);
  } catch {
    return true;
  }
}

/** Build ad image URL. Relative paths (e.g. /uploads/ads/xxx.jpg) become full API URL. */
export function getAdImageUrl(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('http')) return imageUrl;
  const path = imageUrl.startsWith('/') ? imageUrl : `/${imageUrl}`;
  return `${getApiBaseUrl()}${path}`;
}

/** API origin for preconnect (performance: saves ~300ms LCP when API is external).
 * Uses NEXT_PUBLIC_API_URL only—browser must resolve this. BACKEND_URL (e.g. api:3001)
 * is for server-side Docker networking and is not browser-accessible. */
export function getApiOriginForPreconnect(): string | null {
  const url = process.env.NEXT_PUBLIC_API_URL || '';
  if (!url || url.includes('localhost')) return null;
  try {
    const parsed = new URL(url);
    // Exclude Docker/internal hostnames (e.g. "api") that the browser cannot resolve
    const hostname = parsed.hostname;
    if (!hostname || (!hostname.includes('.') && hostname !== 'localhost')) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Build hreflang alternates for a given path.
 *
 * Produces both English (canonical) and French (/fr/...) entries so Google
 * can serve the right language version to the right audience (global).
 *
 * @example
 *   getAlternates('/marketplace')
 *   // → { en: 'https://…/marketplace', fr: 'https://…/fr/marketplace', 'x-default': 'https://…/marketplace' }
 */
export function getAlternates(path = ''): Record<string, string> {
  const enBase = localizedUrl(path, 'en');
  const frBase = localizedUrl(path, 'fr');
  return {
    en: enBase,
    fr: frBase,
    'x-default': enBase,
  };
}
