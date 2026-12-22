import { serverT, type SupportedLanguage } from '@/lib/i18n';
import { isApiSportsThumbnail } from '@/lib/news-image';
import { SITE_URL, getAvatarUrl } from '@/lib/site-config';
import { getServerBackendOrigin, shouldSkipBuildBackendFetch } from '@/lib/seo/server-backend';
import { displayPickHeading, displayPickTitle } from '@betrollover/shared-types';

const API = () => `${getServerBackendOrigin()}/api/v1`;

async function safeFetch(
  input: string,
  init?: RequestInit & { next?: { revalidate?: number | false; tags?: string[] } },
): Promise<Response> {
  if (shouldSkipBuildBackendFetch()) {
    throw new Error('SKIP_BUILD_BACKEND_FETCH');
  }
  return fetch(input, init);
}

export type NewsArticlePublic = {
  id?: number;
  slug: string;
  title: string;
  excerpt: string | null;
  content?: string | null;
  category?: string;
  sport?: string;
  imageUrl: string | null;
  sourceUrl?: string | null;
  publishedAt: string | null;
  updatedAt?: string | null;
  language?: string;
};

export function truncateMetaDescription(text: string, max = 158): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).trimEnd()}…`;
}

export function newsOgImageUrl(imageUrl: string | null | undefined): string {
  if (isApiSportsThumbnail(imageUrl)) return `${SITE_URL}/og-image.png`;
  if (imageUrl?.startsWith('http')) return imageUrl;
  if (imageUrl) return `${SITE_URL}${imageUrl.startsWith('/') ? imageUrl : `/${imageUrl}`}`;
  return `${SITE_URL}/og-image.png`;
}

export async function fetchNewsArticleBySlug(
  slug: string,
  language: SupportedLanguage,
): Promise<NewsArticlePublic | null> {
  if (!slug) return null;
  try {
    const res = await safeFetch(`${API()}/news/${encodeURIComponent(slug)}?language=${language}`, {
      next: { revalidate: 120 },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as NewsArticlePublic;
    if (!data?.slug?.trim() || !data?.title?.trim()) return null;
    return data;
  } catch {
    return null;
  }
}

export async function fetchRelatedNewsArticles(
  language: SupportedLanguage,
  slug: string,
  sport?: string | null,
): Promise<NewsArticlePublic[]> {
  const qs = new URLSearchParams({ limit: '6', language });
  if (sport) qs.set('sport', sport);
  try {
    const res = await safeFetch(`${API()}/news?${qs}`, { next: { revalidate: 120 } });
    if (!res.ok) return [];
    const batch = (await res.json()) as NewsArticlePublic[];
    if (!Array.isArray(batch)) return [];
    return batch.filter((a) => a?.slug && a.slug !== slug).slice(0, 4);
  } catch {
    return [];
  }
}

/** Fetch the most recent published news articles for RSS and Google News sitemap. */
export async function fetchRecentNewsForFeed(
  language: SupportedLanguage = 'en',
  limit = 50,
): Promise<NewsArticlePublic[]> {
  try {
    const res = await safeFetch(`${API()}/news?language=${language}&limit=${limit}&offset=0`, {
      next: { revalidate: 300 },
    });
    if (!res.ok) return [];
    const batch = (await res.json()) as NewsArticlePublic[];
    return Array.isArray(batch) ? batch.filter((a) => Boolean(a?.slug && a?.title)) : [];
  } catch {
    return [];
  }
}

/** Paginate published news for sitemap (one language at a time). */
export async function fetchAllNewsArticlesForSitemap(
  language: SupportedLanguage,
  pageSize = 200,
  maxArticles = 300,
): Promise<Pick<NewsArticlePublic, 'slug' | 'publishedAt'>[]> {
  const out: Pick<NewsArticlePublic, 'slug' | 'publishedAt'>[] = [];
  let offset = 0;
  const maxPages = Math.ceil(maxArticles / pageSize) + 1;

  for (let page = 0; page < maxPages; page++) {
    if (out.length >= maxArticles) break;
    try {
      const res = await safeFetch(
        `${API()}/news?language=${language}&limit=${pageSize}&offset=${offset}`,
        { next: { revalidate: 3600 } },
      );
      if (!res.ok) break;
      const batch = (await res.json()) as NewsArticlePublic[];
      if (!Array.isArray(batch) || batch.length === 0) break;
      for (const a of batch) {
        if (a?.slug) out.push({ slug: a.slug, publishedAt: a.publishedAt ?? null });
        if (out.length >= maxArticles) break;
      }
      if (batch.length < pageSize) break;
      offset += pageSize;
    } catch {
      break;
    }
  }

  return out;
}

export type TipsterProfileSeo = {
  tipster: {
    username: string;
    display_name: string;
    bio: string | null;
    avatar_url: string | null;
    win_rate: number;
    roi: number;
    total_predictions: number;
  };
};

export type TipsterProfileSeoFetch =
  | { state: 'found'; data: TipsterProfileSeo }
  | { state: 'not_found' }
  | { state: 'unavailable' };

/** Full public tipster profile for SSR (Googlebot sees real HTML, not loading shells). */
export async function fetchTipsterProfilePublic(
  username: string,
  options?: { revalidate?: number },
): Promise<Record<string, unknown> | null> {
  if (!username?.trim()) return null;
  try {
    const res = await safeFetch(`${API()}/tipsters/${encodeURIComponent(username)}`, {
      next: { revalidate: options?.revalidate ?? 120 },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    const tipster = data?.tipster as Record<string, unknown> | undefined;
    if (!tipster?.username) return null;
    return data;
  } catch {
    return null;
  }
}

export async function fetchTipsterProfileForSeo(username: string): Promise<TipsterProfileSeoFetch> {
  if (!username?.trim()) return { state: 'not_found' };
  try {
    const res = await safeFetch(`${API()}/tipsters/${encodeURIComponent(username)}`, {
      next: { revalidate: 120 },
    });
    if (res.status === 404) return { state: 'not_found' };
    if (!res.ok) return { state: 'unavailable' };
    const data = (await res.json()) as TipsterProfileSeo;
    if (!data?.tipster?.username) return { state: 'unavailable' };
    return { state: 'found', data };
  } catch {
    return { state: 'unavailable' };
  }
}

export async function fetchTipsterUsernamesForSitemap(): Promise<string[]> {
  try {
    const res = await safeFetch(`${API()}/tipsters/sitemap/usernames`, { next: { revalidate: 3600 } });
    if (!res.ok) return [];
    const data = (await res.json()) as { usernames?: string[] };
    return Array.isArray(data.usernames) ? data.usernames : [];
  } catch {
    return [];
  }
}

export function tipsterOgImageUrl(avatarPath: string | null | undefined): string {
  const resolved = getAvatarUrl(avatarPath ?? null, 512);
  if (!resolved) return `${SITE_URL}/og-image.png`;
  if (resolved.startsWith('http')) return resolved;
  const base = SITE_URL.replace(/\/$/, '');
  return `${base}${resolved.startsWith('/') ? resolved : `/${resolved}`}`;
}

export type ResourceItemPublic = {
  slug: string;
  title: string;
  excerpt: string | null;
  language?: string;
  category?: { slug: string; name: string };
  publishedAt?: string | null;
};

export async function fetchResourceItemForSeo(
  categorySlug: string,
  itemSlug: string,
  language: SupportedLanguage,
): Promise<ResourceItemPublic | null> {
  if (!categorySlug || !itemSlug) return null;
  try {
    const res = await safeFetch(
      `${API()}/resources/categories/${encodeURIComponent(categorySlug)}/items/${encodeURIComponent(itemSlug)}?language=${language}`,
      { next: { revalidate: 120 } },
    );
    if (!res.ok) return null;
    return (await res.json()) as ResourceItemPublic;
  } catch {
    return null;
  }
}

type ResourceItemListRow = {
  slug: string;
  publishedAt?: string | null;
  category?: { slug: string } | null;
};

/** Paginated published resource guides for sitemap. */
export async function fetchAllResourceItemsForSitemap(
  language: SupportedLanguage,
  pageSize = 200,
): Promise<Array<{ categorySlug: string; itemSlug: string; publishedAt: string | null }>> {
  const out: Array<{ categorySlug: string; itemSlug: string; publishedAt: string | null }> = [];
  let offset = 0;
  for (let p = 0; p < 250; p++) {
    try {
      const res = await safeFetch(
        `${API()}/resources/items?language=${language}&limit=${pageSize}&offset=${offset}`,
        { next: { revalidate: 3600 } },
      );
      if (!res.ok) break;
      const batch = (await res.json()) as ResourceItemListRow[];
      if (!Array.isArray(batch) || batch.length === 0) break;
      for (const row of batch) {
        const cat = row.category?.slug;
        if (!row.slug || !cat) continue;
        out.push({
          categorySlug: cat,
          itemSlug: row.slug,
          publishedAt: row.publishedAt != null ? String(row.publishedAt) : null,
        });
      }
      if (batch.length < pageSize) break;
      offset += pageSize;
    } catch {
      break;
    }
  }
  return out;
}

/** Public marketplace coupon fields used for `/coupons/[id]` metadata (free pending + settled). */
export type PublicCouponMeta = {
  id: number;
  title?: string | null;
  totalOdds?: number | string | null;
  price?: number | string | null;
  status?: string | null;
  result?: string | null;
  requiresSubscription?: boolean;
  tipster?: {
    displayName?: string | null;
    username?: string | null;
    winRate?: number | null;
    roi?: number | null;
  } | null;
  picks?: Array<{
    homeTeamName?: string | null;
    awayTeamName?: string | null;
    matchDescription?: string | null;
    prediction?: string | null;
    outcomeKey?: string | null;
    matchDate?: string | null;
    leagueLabel?: string | null;
  }> | null;
};

export async function fetchPublicCouponMeta(
  id: number,
  options?: { revalidate?: number },
): Promise<PublicCouponMeta | null> {
  if (!Number.isFinite(id) || id < 1) return null;
  try {
    const res = await safeFetch(`${API()}/accumulators/${id}/public`, {
      next: { revalidate: options?.revalidate ?? 120 },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as PublicCouponMeta;
    if (!data?.id || !Number.isFinite(Number(data.id))) return null;
    return data;
  } catch {
    return null;
  }
}

function couponTitleLegs(coupon: PublicCouponMeta) {
  return (coupon.picks || []).map((p) => ({
    homeTeam: p.homeTeamName,
    awayTeam: p.awayTeamName,
    matchDescription: p.matchDescription,
    prediction: p.prediction,
    outcomeKey: p.outcomeKey,
    matchDate: p.matchDate,
  }));
}

export function couponDisplayTitle(coupon: PublicCouponMeta, locale: SupportedLanguage = 'en'): string {
  return displayPickTitle(
    coupon.title,
    couponTitleLegs(coupon),
    serverT('seo.pick_fallback_title', locale),
  );
}

export function couponDisplayHeading(coupon: PublicCouponMeta, locale: SupportedLanguage = 'en'): string {
  return displayPickHeading(
    coupon.title,
    couponTitleLegs(coupon),
    serverT('seo.pick_fallback_title', locale),
  );
}

export function couponMetaTitle(coupon: PublicCouponMeta, locale: SupportedLanguage = 'en'): string {
  return couponDisplayTitle(coupon, locale);
}

export function couponMetaDescription(coupon: PublicCouponMeta, locale: SupportedLanguage = 'en'): string {
  const tipster =
    coupon.tipster?.displayName?.trim() ||
    coupon.tipster?.username?.trim() ||
    serverT('seo.pick_tipster_fallback', locale);
  const display = couponDisplayTitle(coupon, locale);
  const oddsRaw = coupon.totalOdds != null ? Number(coupon.totalOdds) : NaN;
  const odds = Number.isFinite(oddsRaw) ? oddsRaw.toFixed(2) : null;
  const priceRaw = coupon.price != null ? Number(coupon.price) : NaN;
  const priceLabel = Number.isFinite(priceRaw) && priceRaw > 0
    ? serverT('seo.pick_meta_paid', locale)
    : serverT('seo.pick_meta_free', locale);
  const resultKey = (coupon.result || 'pending').toLowerCase();
  const knownResults = ['won', 'lost', 'void'];
  const result = serverT(
    `seo.pick_meta_result_${knownResults.includes(resultKey) ? resultKey : 'pending'}`,
    locale,
  );
  const league = coupon.picks?.find((p) => p.leagueLabel?.trim())?.leagueLabel?.trim();
  const leaguePart = league ? serverT('seo.pick_meta_league', locale, { league }) : '';
  const oddsPart = odds ? serverT('seo.pick_meta_odds', locale, { odds }) : '';
  return truncateMetaDescription(
    serverT('seo.pick_meta_desc', locale, {
      title: display,
      price: priceLabel,
      tipster,
      league: leaguePart,
      odds: oddsPart,
      result,
    }),
    155,
  );
}

function numericId(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

function readPagedItems(data: unknown, offset: number, pageSize: number): { items: Record<string, unknown>[]; hasMore: boolean } {
  if (Array.isArray(data)) {
    return { items: data as Record<string, unknown>[], hasMore: data.length >= pageSize };
  }
  if (!data || typeof data !== 'object') return { items: [], hasMore: false };
  const obj = data as Record<string, unknown>;
  const items = Array.isArray(obj.items) ? (obj.items as Record<string, unknown>[]) : [];
  const total = typeof obj.total === 'number' ? obj.total : typeof obj.total_count === 'number' ? obj.total_count : null;
  let hasMore = items.length >= pageSize;
  if ('hasMore' in obj || 'has_more' in obj) {
    hasMore = obj.hasMore === true || obj.has_more === true;
  } else if (total != null) {
    hasMore = offset + items.length < total;
  }
  return { items, hasMore };
}

/** Settled archive + active marketplace coupon IDs for sitemap (fails soft). */
export async function fetchCouponIdsForSitemap(max = 200): Promise<Array<{ id: number; lastModified: string | null }>> {
  const byId = new Map<number, string | null>();

  const pull = async (path: string, pageSize: number) => {
    for (let offset = 0; offset < max && byId.size < max; offset += pageSize) {
      try {
        const res = await safeFetch(`${API()}${path}&limit=${pageSize}&offset=${offset}`, {
          next: { revalidate: 3600 },
        });
        if (!res.ok) break;
        const { items, hasMore } = readPagedItems(await res.json(), offset, pageSize);
        if (items.length === 0) break;
        for (const row of items) {
          const id = numericId(row.id);
          if (!id || byId.has(id)) continue;
          const updated =
            (typeof row.updatedAt === 'string' && row.updatedAt) ||
            (typeof row.createdAt === 'string' && row.createdAt) ||
            null;
          byId.set(id, updated);
        }
        if (!hasMore || items.length < pageSize) break;
      } catch {
        break;
      }
    }
  };

  await pull('/accumulators/archive?', 200);
  await pull('/accumulators/marketplace/public?', 100);
  const rows = [...byId.entries()].map(([id, lastModified]) => ({ id, lastModified }));
  rows.sort((a, b) => {
    const ta = a.lastModified ? Date.parse(a.lastModified) : 0;
    const tb = b.lastModified ? Date.parse(b.lastModified) : 0;
    return tb - ta;
  });
  return rows.slice(0, max);
}

/** Live, upcoming, and recent platform fixtures for sitemap. */
export async function fetchMatchIdsForSitemap(max = 48): Promise<Array<{ id: number; lastModified: string | null }>> {
  const byId = new Map<number, string | null>();
  const ingest = (rows: unknown) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const obj = row as Record<string, unknown>;
      const id = numericId(obj.id);
      if (!id) continue;
      const updated =
        (typeof obj.syncedAt === 'string' && obj.syncedAt) ||
        (typeof obj.matchDate === 'string' && obj.matchDate) ||
        null;
      if (!byId.has(id)) byId.set(id, updated);
    }
  };

  try {
    const res = await safeFetch(`${API()}/fixtures/platform/live-scores?archiveHours=168`, {
      next: { revalidate: 900 },
    });
    if (res.ok) {
      const payload = (await res.json()) as Record<string, unknown>;
      ingest(payload.live);
      ingest(payload.upcoming);
      ingest(payload.recent);
    }
  } catch {
    /* backend unavailable */
  }

  const rows = [...byId.entries()].map(([id, lastModified]) => ({ id, lastModified }));
  rows.sort((a, b) => {
    const ta = a.lastModified ? Date.parse(a.lastModified) : 0;
    const tb = b.lastModified ? Date.parse(b.lastModified) : 0;
    return tb - ta;
  });
  return rows.slice(0, max);
}
