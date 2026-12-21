import type { Metadata } from 'next';
import { localizedUrl, seoAlternates, SITE_URL } from '@/lib/site-config';
import { getLocale, serverT } from '@/lib/i18n';
import {
  couponDisplayTitle,
  couponMetaDescription,
  couponMetaTitle,
  fetchPublicCouponMeta,
} from '@/lib/seo/public-content';
import { BreadcrumbJsonLd } from '@/components/BreadcrumbJsonLd';
import { PaywalledContentJsonLd } from '@/components/seo/PaywalledContentJsonLd';
import { ProductOfferJsonLd } from '@/components/seo/ProductOfferJsonLd';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id: raw } = await params;
  const id = parseInt(raw, 10);
  const locale = await getLocale();
  if (!Number.isFinite(id)) {
    return { title: serverT('pick_detail.not_found_title', locale), robots: { index: false, follow: true } };
  }

  const coupon = await fetchPublicCouponMeta(id, { revalidate: 120 });
  const path = `/coupons/${id}`;
  const canonical = localizedUrl(path, locale);

  if (!coupon) {
    const alternates = seoAlternates(path, locale);
    return {
      title: serverT('pick_detail.not_found_title', locale),
      description: serverT('seo.pick_missing_desc', locale),
      alternates,
      openGraph: { url: alternates.canonical },
      robots: { index: false, follow: true },
    };
  }

  const title = couponMetaTitle(coupon, locale);
  const description = couponMetaDescription(coupon, locale);

  const alternates = seoAlternates(path, locale);
  const ogImage = `${SITE_URL.replace(/\/$/, '')}/coupons/${id}/opengraph-image`;

  return {
    title,
    description,
    alternates,
    openGraph: {
      type: 'website',
      url: alternates.canonical ?? canonical,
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
    robots: { index: true, follow: true },
  };
}

export default async function CouponDetailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id: raw } = await params;
  const id = parseInt(raw, 10);
  const locale = await getLocale();
  const path = Number.isFinite(id) ? `/coupons/${id}` : '/coupons';
  const pageUrl = localizedUrl(path, locale);

  const coupon = Number.isFinite(id) ? await fetchPublicCouponMeta(id, { revalidate: 120 }) : null;
  const title = coupon
    ? couponDisplayTitle(coupon, locale)
    : serverT('pick_detail.not_found_title', locale);
  const price = coupon?.price != null ? Number(coupon.price) : NaN;
  const paid = Number.isFinite(price) && price > 0;
  // Only emit Product/Offer while a paid pick is still live & unsettled; settled slips are records, not items for sale.
  const isActiveOffer =
    (!coupon?.result || coupon.result === 'pending') &&
    (!coupon?.status || coupon.status === 'active');

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', url: localizedUrl('/', locale) },
          { name: 'Marketplace', url: localizedUrl('/marketplace', locale) },
          { name: title, url: pageUrl },
        ]}
      />
      {paid && coupon && isActiveOffer ? (
        <ProductOfferJsonLd
          items={[
            {
              name: title,
              description: couponMetaDescription(coupon, locale),
              price,
              currency: 'GHS',
              url: `${SITE_URL.replace(/\/$/, '')}${path}`,
            },
          ]}
        />
      ) : null}
      {coupon && (paid || coupon.requiresSubscription === true) ? (
        <PaywalledContentJsonLd url={pageUrl} headline={title} />
      ) : null}
      {children}
    </>
  );
}
