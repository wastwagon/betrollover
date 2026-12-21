import { SITE_NAME, SITE_URL } from '@/lib/site-config';
import { fetchRecentNewsForFeed } from '@/lib/seo/public-content';

export const dynamic = 'force-dynamic';

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Google News XML sitemap — highlights articles published within the last 48 hours
 * (falls back to the 20 most recent articles so the feed is never empty).
 */
export async function GET() {
  const articles = await fetchRecentNewsForFeed('en', 100);
  const cutoff = Date.now() - FORTY_EIGHT_HOURS_MS;

  const recent48h = articles.filter((a) => {
    if (!a.publishedAt) return false;
    const ms = Date.parse(a.publishedAt);
    return !Number.isNaN(ms) && ms >= cutoff;
  });

  const selected = recent48h.length > 0 ? recent48h : articles.slice(0, 20);

  const entries = selected
    .map((article) => {
      const loc = `${SITE_URL}/news/${encodeURIComponent(article.slug)}`;
      const pubIso =
        article.publishedAt && !Number.isNaN(Date.parse(article.publishedAt))
          ? new Date(article.publishedAt).toISOString()
          : new Date().toISOString();
      const lang = (article.language || 'en').toLowerCase().slice(0, 2);
      return [
        '  <url>',
        `    <loc>${escapeXml(loc)}</loc>`,
        '    <news:news>',
        '      <news:publication>',
        `        <news:name>${escapeXml(SITE_NAME)}</news:name>`,
        `        <news:language>${escapeXml(lang)}</news:language>`,
        '      </news:publication>',
        `      <news:publication_date>${escapeXml(pubIso)}</news:publication_date>`,
        `      <news:title>${escapeXml(article.title)}</news:title>`,
        '    </news:news>',
        '  </url>',
      ].join('\n');
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${entries}
</urlset>
`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1800',
    },
  });
}
