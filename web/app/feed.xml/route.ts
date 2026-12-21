import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/lib/site-config';
import { fetchRecentNewsForFeed, newsOgImageUrl } from '@/lib/seo/public-content';

export const dynamic = 'force-dynamic';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function GET() {
  const articles = await fetchRecentNewsForFeed('en', 50);
  const lastBuildDate =
    articles[0]?.publishedAt && !Number.isNaN(Date.parse(articles[0].publishedAt))
      ? new Date(articles[0].publishedAt).toUTCString()
      : new Date().toUTCString();

  const items = articles
    .map((article) => {
      const link = `${SITE_URL}/news/${encodeURIComponent(article.slug)}`;
      const pubDate =
        article.publishedAt && !Number.isNaN(Date.parse(article.publishedAt))
          ? new Date(article.publishedAt).toUTCString()
          : lastBuildDate;
      const description = (article.excerpt || article.title).trim();
      const image = newsOgImageUrl(article.imageUrl);
      const category = article.category ? `<category>${escapeXml(article.category)}</category>` : '';
      return [
        '    <item>',
        `      <title>${escapeXml(article.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
        `      <description>${escapeXml(description)}</description>`,
        category ? `      ${category}` : '',
        `      <media:content url="${escapeXml(image)}" medium="image" />`,
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${escapeXml(`${SITE_NAME} Football News`)}</title>
    <link>${escapeXml(`${SITE_URL}/news`)}</link>
    <description>${escapeXml(SITE_DESCRIPTION)}</description>
    <language>en-gh</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${escapeXml(`${SITE_URL}/feed.xml`)}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1800',
    },
  });
}
