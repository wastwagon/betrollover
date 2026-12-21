import { SITE_URL } from '@/lib/site-config';

interface ArticleJsonLdProps {
  title: string;
  excerpt?: string | null;
  imageUrl?: string | null;
  publishedAt?: string | null;
  updatedAt?: string | null;
  slug: string;
  author?: string;
  /** Absolute canonical URL. Defaults to the English /news/{slug} page. */
  url?: string;
}

export function ArticleJsonLd({
  title,
  excerpt,
  imageUrl,
  publishedAt,
  updatedAt,
  slug,
  author,
  url,
}: ArticleJsonLdProps) {
  const pageUrl = url || `${SITE_URL}/news/${slug}`;
  const image = imageUrl?.startsWith('http') ? imageUrl : imageUrl ? `${SITE_URL}${imageUrl}` : `${SITE_URL}/og-image.png`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: title,
    description: excerpt || title,
    image: image,
    datePublished: publishedAt || undefined,
    dateModified: updatedAt || publishedAt || undefined,
    author: author
      ? { '@type': 'Person', name: author }
      : { '@type': 'Organization', name: 'BetRollover', url: SITE_URL },
    publisher: {
      '@type': 'Organization',
      name: 'BetRollover',
      logo: { '@type': 'ImageObject', url: `${SITE_URL}/BetRollover-logo.png` },
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': pageUrl },
    url: pageUrl,
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  );
}
