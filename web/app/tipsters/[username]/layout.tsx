import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { PersonJsonLd } from '@/components/PersonJsonLd';
import { localizedUrl, seoAlternates, SITE_URL } from '@/lib/site-config';
import { getLocale, serverT } from '@/lib/i18n';
import {
  fetchTipsterProfileForSeo,
  truncateMetaDescription,
} from '@/lib/seo/public-content';
import { TIPSTER_SLUG_REDIRECTS } from '@/lib/seo/tipster-slug-redirects';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const locale = await getLocale();
  const result = await fetchTipsterProfileForSeo(username);

  if (result.state === 'not_found') {
    return {
      title: serverT('tipster.not_found', locale),
      robots: { index: false, follow: true },
    };
  }

  if (result.state === 'unavailable') {
    const title = `@${username}`;
    return {
      title,
      description: serverT('tipster.predictions', locale),
      robots: { index: true, follow: true },
      alternates: seoAlternates(`/tipsters/${username}`, locale),
    };
  }

  const tip = result.data.tipster;
  const title = `${tip.display_name} (@${tip.username})`;
  const roiNum = Number(tip.roi || 0);
  const profitLabel = `${roiNum >= 0 ? '+' : '-'}GHS ${Math.abs(roiNum).toFixed(1)} ${serverT('tipster.roi', locale)}`;
  const statsLine = `${Number(tip.win_rate).toFixed(1)}% ${serverT('tipster.win_rate', locale)} · ${profitLabel}`;
  const description = truncateMetaDescription(
    tip.bio?.trim() || `${statsLine} · ${tip.total_predictions} ${serverT('tipster.predictions', locale)}`,
  );
  const canonical = localizedUrl(`/tipsters/${encodeURIComponent(tip.username)}`, locale);
  const ogImage = `${SITE_URL.replace(/\/$/, '')}/tipsters/${encodeURIComponent(tip.username)}/opengraph-image`;

  return {
    title,
    description,
    robots: { index: true, follow: true },
    alternates: seoAlternates(`/tipsters/${tip.username}`, locale),
    openGraph: {
      url: canonical,
      title,
      description,
      images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}

export default async function TipsterUsernameLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const locale = await getLocale();
  const tipsterPath = (slug: string) => (locale === 'fr' ? `/fr/tipsters/${slug}` : `/tipsters/${slug}`);
  const result = await fetchTipsterProfileForSeo(username);

  if (result.state === 'not_found') {
    notFound();
  }

  const tip = result.state === 'found' ? result.data.tipster : null;
  // Only redirect old → new (never new → old during migration).
  const wantedNew = TIPSTER_SLUG_REDIRECTS[username.trim().toLowerCase()];
  if (wantedNew && tip?.username?.toLowerCase() === wantedNew.toLowerCase()) {
    permanentRedirect(tipsterPath(encodeURIComponent(tip.username)));
  }

  return (
    <>
      {tip && (
        <PersonJsonLd
          username={tip.username}
          displayName={tip.display_name}
          avatarUrl={tip.avatar_url}
          bio={tip.bio}
          winRate={tip.win_rate}
          totalPredictions={tip.total_predictions}
          url={localizedUrl(`/tipsters/${tip.username}`, locale)}
          locale={locale}
        />
      )}
      {children}
    </>
  );
}
