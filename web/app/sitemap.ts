import { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site-config';
import {
  fetchAllNewsArticlesForSitemap,
  fetchAllResourceItemsForSitemap,
  fetchCouponIdsForSitemap,
  fetchMatchIdsForSitemap,
  fetchTipsterUsernamesForSitemap,
} from '@/lib/seo/public-content';
import {
  SITEMAP_COUPON_MAX,
  SITEMAP_MATCH_MAX,
  SITEMAP_NEWS_MAX_PER_LANGUAGE,
  sortNewsByPublished,
} from '@/lib/seo/sitemap-limits';
import { isSubscriptionsEnabled } from '@/lib/subscriptions-enabled';
import { isRedirectedTipsterUsername } from '@/lib/seo/tipster-slug-redirects';

/**
 * Core pages that exist in both English (canonical) and French (/fr/...) versions.
 * High-priority SEO pages are listed first.
 */
const LOCALISED_PAGES: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
  priority: number;
}> = [
  { path: '/',                       changeFrequency: 'weekly',  priority: 1.0  },
  { path: '/buy-football-tips',      changeFrequency: 'weekly',  priority: 0.95 },
  { path: '/football-tips-ghana',    changeFrequency: 'weekly',  priority: 0.93 },
  { path: '/football-predictions-today', changeFrequency: 'daily', priority: 0.92 },
  { path: '/ghana-premier-league-predictions', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/btts-predictions',       changeFrequency: 'weekly',  priority: 0.87 },
  { path: '/over-2-5-goals-predictions', changeFrequency: 'weekly', priority: 0.87 },
  { path: '/track-record',           changeFrequency: 'daily',   priority: 0.92 },
  { path: '/marketplace',            changeFrequency: 'daily',   priority: 0.9  },
  { path: '/tipsters',               changeFrequency: 'daily',   priority: 0.9  },
  { path: '/leaderboard',            changeFrequency: 'daily',   priority: 0.8  },
  { path: '/acca-generator',         changeFrequency: 'weekly',  priority: 0.85 },
  { path: '/rollover',               changeFrequency: 'daily',   priority: 0.8  },
  { path: '/live-scores',            changeFrequency: 'hourly',  priority: 0.8  },
  { path: '/league-tables',          changeFrequency: 'daily',   priority: 0.75 },
  { path: '/news',                   changeFrequency: 'daily',   priority: 0.8  },
  { path: '/resources',              changeFrequency: 'weekly',  priority: 0.7  },
  { path: '/guides',                 changeFrequency: 'weekly',  priority: 0.65 },
  { path: '/guides/what-is-rollover-in-betting', changeFrequency: 'monthly', priority: 0.75 },
  { path: '/guides/how-1x2-predictions-work', changeFrequency: 'monthly', priority: 0.75 },
  { path: '/guides/purchase-protection', changeFrequency: 'monthly', priority: 0.6  },
  { path: '/guides/ghana-free-tips-vs-protected', changeFrequency: 'monthly', priority: 0.65 },
  { path: '/guides/evaluate-tipsters', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/guides/read-tipster-stats', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/guides/how-accumulators-settle', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/guides/free-and-paid-picks', changeFrequency: 'monthly', priority: 0.65 },
  { path: '/guides/leaderboard-ranking', changeFrequency: 'monthly', priority: 0.65 },
  { path: '/about',                  changeFrequency: 'monthly', priority: 0.6  },
  { path: '/how-it-works',           changeFrequency: 'monthly', priority: 0.6  },
  { path: '/learn',                  changeFrequency: 'monthly', priority: 0.7  },
  { path: '/contact',                changeFrequency: 'monthly', priority: 0.6  },
  { path: '/support',                changeFrequency: 'monthly', priority: 0.55 },
  { path: '/coupons/archive',        changeFrequency: 'daily',   priority: 0.7  },
  { path: '/terms',                  changeFrequency: 'monthly', priority: 0.4  },
  { path: '/privacy',                changeFrequency: 'monthly', priority: 0.4  },
  { path: '/responsible-gambling',   changeFrequency: 'monthly', priority: 0.4  },
];

/** English-only pages (auth flows, user dashboards — no French variant needed). */
const EN_ONLY_PAGES: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
  priority: number;
}> = [
  ...(isSubscriptionsEnabled()
    ? [{ path: '/subscriptions/marketplace', changeFrequency: 'daily' as const, priority: 0.9 }]
    : []),
  { path: '/tools/converter',   changeFrequency: 'weekly',  priority: 0.5 },
  { path: '/llms.txt',          changeFrequency: 'weekly',  priority: 0.55 },
  { path: '/agent-brief.md',    changeFrequency: 'weekly',  priority: 0.55 },
];

type DynamicSitemapResult = {
  entries: MetadataRoute.Sitemap;
  latestCoupon?: Date;
  latestMatch?: Date;
  latestNews?: Date;
};

function maxValidDate(current: Date | undefined, candidate: string | null | undefined): Date | undefined {
  if (!candidate) return current;
  const d = new Date(candidate);
  if (Number.isNaN(d.getTime())) return current;
  if (!current || d.getTime() > current.getTime()) return d;
  return current;
}

/**
 * Dynamic URLs from the API. Deep links are English-only here; pages still expose
 * hreflang for /fr. That cuts duplicate "crawled, not indexed" /fr/coupons/* noise.
 */
async function dynamicSitemapEntries(origin: string): Promise<DynamicSitemapResult> {
  const out: MetadataRoute.Sitemap = [];
  let latestCoupon: Date | undefined;
  let latestMatch: Date | undefined;
  let latestNews: Date | undefined;
  try {
    const [enNews, enResources, frResources, usernames, coupons, matches] = await Promise.all([
      fetchAllNewsArticlesForSitemap('en', 200, SITEMAP_NEWS_MAX_PER_LANGUAGE),
      fetchAllResourceItemsForSitemap('en'),
      fetchAllResourceItemsForSitemap('fr'),
      fetchTipsterUsernamesForSitemap(),
      fetchCouponIdsForSitemap(SITEMAP_COUPON_MAX),
      fetchMatchIdsForSitemap(SITEMAP_MATCH_MAX),
    ]);

    const seenEn = new Set<string>();
    for (const a of sortNewsByPublished(enNews)) {
      if (!a.slug || seenEn.has(a.slug)) continue;
      seenEn.add(a.slug);
      latestNews = maxValidDate(latestNews, a.publishedAt);
      out.push({
        url: `${origin}/news/${encodeURIComponent(a.slug)}`,
        lastModified: a.publishedAt ? new Date(a.publishedAt) : undefined,
        changeFrequency: 'weekly',
        priority: 0.65,
      });
    }

    const seenResEn = new Set<string>();
    for (const r of enResources) {
      const key = `${r.categorySlug}/${r.itemSlug}`;
      if (seenResEn.has(key)) continue;
      seenResEn.add(key);
      out.push({
        url: `${origin}/resources/${encodeURIComponent(r.categorySlug)}/${encodeURIComponent(r.itemSlug)}`,
        lastModified: r.publishedAt ? new Date(r.publishedAt) : undefined,
        changeFrequency: 'monthly',
        priority: 0.55,
      });
    }

    const seenResFr = new Set<string>();
    for (const r of frResources) {
      const key = `${r.categorySlug}/${r.itemSlug}`;
      if (seenResFr.has(key)) continue;
      seenResFr.add(key);
      out.push({
        url: `${origin}/fr/resources/${encodeURIComponent(r.categorySlug)}/${encodeURIComponent(r.itemSlug)}`,
        lastModified: r.publishedAt ? new Date(r.publishedAt) : undefined,
        changeFrequency: 'monthly',
        priority: 0.5,
      });
    }

    for (const c of coupons) {
      latestCoupon = maxValidDate(latestCoupon, c.lastModified);
      const lastModified = c.lastModified ? new Date(c.lastModified) : undefined;
      out.push({
        url: `${origin}/coupons/${c.id}`,
        ...(lastModified && !Number.isNaN(lastModified.getTime()) ? { lastModified } : {}),
        changeFrequency: 'daily',
        priority: 0.65,
      });
    }

    for (const m of matches) {
      latestMatch = maxValidDate(latestMatch, m.lastModified);
      const lastModified = m.lastModified ? new Date(m.lastModified) : undefined;
      out.push({
        url: `${origin}/matches/${m.id}`,
        ...(lastModified && !Number.isNaN(lastModified.getTime()) ? { lastModified } : {}),
        changeFrequency: 'hourly',
        priority: 0.7,
      });
    }

    const tipsterSeen = new Set<string>();
    for (const u of usernames) {
      if (!u || isRedirectedTipsterUsername(u)) continue;
      const key = u.toLowerCase();
      if (tipsterSeen.has(key)) continue;
      tipsterSeen.add(key);
      out.push({
        url: `${origin}/tipsters/${encodeURIComponent(u)}`,
        ...(latestCoupon ? { lastModified: latestCoupon } : {}),
        changeFrequency: 'daily',
        priority: 0.75,
      });
    }
  } catch {
    /* backend unavailable during build — static hub URLs still valid */
  }
  return { entries: out, latestCoupon, latestMatch, latestNews };
}

function hubLastModified(path: string, latest: DynamicSitemapResult): Date | undefined {
  const newestAny = [latest.latestCoupon, latest.latestMatch, latest.latestNews]
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => b.getTime() - a.getTime())[0];

  if (path === '/') return newestAny;
  if (path === '/news') return latest.latestNews;
  if (path === '/live-scores' || path === '/league-tables') return latest.latestMatch ?? latest.latestCoupon;
  if (
    path === '/marketplace' ||
    path === '/tipsters' ||
    path === '/leaderboard' ||
    path === '/track-record' ||
    path === '/rollover' ||
    path === '/coupons/archive' ||
    path === '/football-predictions-today' ||
    path === '/football-tips-ghana' ||
    path === '/buy-football-tips' ||
    path === '/ghana-premier-league-predictions' ||
    path === '/btts-predictions' ||
    path === '/over-2-5-goals-predictions'
  ) {
    return latest.latestCoupon ?? latest.latestMatch;
  }
  return undefined;
}

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = SITE_URL.replace(/\/$/, '');
  const dynamic = await dynamicSitemapEntries(base);

  const localised: MetadataRoute.Sitemap = LOCALISED_PAGES.flatMap(({ path, changeFrequency, priority }) => {
    const enUrl  = path === '/' ? base : `${base}${path}`;
    const frUrl  = `${base}/fr${path === '/' ? '' : path}`;
    const lastModified = hubLastModified(path, dynamic);
    const mod = lastModified ? { lastModified } : {};
    return [
      { url: enUrl, ...mod, changeFrequency, priority },
      { url: frUrl, ...mod, changeFrequency, priority: Math.max(priority - 0.05, 0.1) },
    ];
  });

  const enOnly: MetadataRoute.Sitemap = EN_ONLY_PAGES.map(({ path, changeFrequency, priority }) => ({
    url: `${base}${path}`,
    changeFrequency,
    priority,
  }));

  return [...localised, ...enOnly, ...dynamic.entries];
}
