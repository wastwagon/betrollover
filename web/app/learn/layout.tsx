import type { Metadata } from 'next';
import { SITE_URL, SITE_NAME, localizedUrl, seoAlternates } from '@/lib/site-config';
import { getLocale, serverT } from '@/lib/i18n';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const title = serverT('seo.learn_title', locale);
  const description = serverT('seo.learn_desc', locale);
  return {
    title,
    description,
    alternates: seoAlternates('/learn', locale),
    openGraph: {
      url: localizedUrl('/learn', locale),
      title,
      description: serverT('seo.learn_og_desc', locale),
    },
  };
}

export default async function LearnLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const pageUrl = localizedUrl('/learn', locale);
  const learnPageJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: serverT('seo.learn_title', locale),
    description: serverT('seo.learn_og_desc', locale),
    url: pageUrl,
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: SITE_URL,
      logo: { '@type': 'ImageObject', url: `${SITE_URL.replace(/\/$/, '')}/BetRollover-logo.png` },
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': pageUrl },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(learnPageJsonLd) }}
      />
      {children}
    </>
  );
}
