import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import localFont from 'next/font/local';
import { QueryProvider } from '@/components/QueryProvider';
import { SlipCartProvider } from '@/context/SlipCartContext';
import { CurrencyProvider } from '@/context/CurrencyContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { SkipToMainContent } from '@/components/SkipToMainContent';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { RateAppPrompt } from '@/components/RateAppPrompt';
import { LocaleSuggestionBanner } from '@/components/LocaleSuggestionBanner';
import { WebViewStatusBarSync } from '@/components/WebViewStatusBarSync';
import { AppFeedbackProvider } from '@/components/feedback/AppFeedback';
import { ThemeSync } from '@/components/theme/ThemeControls';
import { THEME_INIT_SCRIPT } from '@/lib/theme';
import { AnalyticsBeacon } from '@/components/AnalyticsBeacon';
import { GoogleTagManagerNoScript } from '@/components/GoogleTagManagerNoScript';
import { ThirdPartyTags } from '@/components/ThirdPartyTags';
import { JsonLdScript } from '@/components/JsonLdScript';
import { PathBreadcrumbJsonLd } from '@/components/seo/PathBreadcrumbJsonLd';
import { SITE_URL, SITE_NAME, SITE_DESCRIPTION, SITE_KEYWORDS, SITE_DEFAULT_TITLE, localizedUrl } from '@/lib/site-config';
import { getLocale, getDictionary, serverT } from '@/lib/i18n';
import { isFreeVipEnabled } from '@/lib/free-vip';
import './globals.css';

/** Self-hosted so Coolify/Docker builds do not fetch fonts.googleapis.com (flaky / blocked → next/font null parse). */
/** Preload only 400 + 600 — fewer bytes on the LCP critical path (PSI font chain). */
const dmSans = localFont({
  src: [
    { path: '../fonts/dm-sans-400.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/dm-sans-600.woff2', weight: '600', style: 'normal' },
  ],
  variable: '--font-dm-sans',
  display: 'swap',
});

const displayFont = localFont({
  src: [
    { path: '../fonts/bricolage-500.woff2', weight: '500', style: 'normal' },
    { path: '../fonts/bricolage-600.woff2', weight: '600', style: 'normal' },
    { path: '../fonts/bricolage-700.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-display',
  display: 'swap',
  preload: false,
});

// Ensure we only pass strings to className (avoids "Objects are not valid as React child" during hydration)
const fontClassName = [dmSans?.variable, displayFont?.variable].filter((v): v is string => typeof v === 'string').join(' ');

const googleSiteVerification = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim();

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const isFr = locale === 'fr';
  const defaultTitle = isFr ? serverT('seo.home_title', 'fr') : SITE_DEFAULT_TITLE;
  const defaultDescription = isFr
    ? serverT(isFreeVipEnabled() ? 'seo.home_desc_free_vip' : 'seo.home_desc', 'fr')
    : SITE_DESCRIPTION;

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      default: defaultTitle,
      template: `%s | ${SITE_NAME}`,
    },
    description: defaultDescription,
    keywords: SITE_KEYWORDS,
    authors: [{ name: SITE_NAME, url: SITE_URL }],
    creator: SITE_NAME,
    publisher: SITE_NAME,
    formatDetection: { email: false, address: false, telephone: false },
    icons: {
      icon: [
        { url: '/favicon.svg', type: 'image/svg+xml' },
        { url: '/BetRollover-logo.png', type: 'image/png', sizes: '512x512' },
      ],
      shortcut: '/favicon.svg',
      apple: '/BetRollover-logo.png',
    },
    manifest: '/manifest.json',
    /** Agent discovery: curated English map + full brief (not competitor copy). */
    alternates: {
      types: {
        'application/rss+xml': [{ url: '/feed.xml', title: 'BetRollover Football News RSS' }],
        'text/plain': [{ url: '/llms.txt', title: 'llms.txt' }],
        'text/markdown': [{ url: '/agent-brief.md', title: 'BetRollover agent brief' }],
      },
    },
    openGraph: {
      type: 'website',
      locale: isFr ? 'fr_FR' : 'en',
      alternateLocale: isFr
        ? ['en', 'en_GH', 'en_GB', 'en_US', 'en_NG', 'en_ZA', 'en_KE']
        : ['en_GH', 'en_GB', 'en_US', 'en_NG', 'en_ZA', 'en_KE', 'fr_FR'],
      url: localizedUrl('/', locale),
      siteName: SITE_NAME,
      title: defaultTitle,
      description: defaultDescription,
      images: [
        {
          url: '/og-image.png',
          type: 'image/png',
          width: 1200,
          height: 630,
          alt: isFr
            ? `${SITE_NAME} — pronostics football vérifiés avec remboursement garanti`
            : `${SITE_NAME} — verified football tipster marketplace`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: defaultTitle,
      description: defaultDescription,
      creator: '@betrollover',
      images: [
        {
          url: '/og-image.png',
          type: 'image/png',
          alt: isFr
            ? `${SITE_NAME} — pronostics football vérifiés`
            : `${SITE_NAME} — verified sports tips marketplace`,
        },
      ],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
    category: 'sports',
    appleWebApp: {
      capable: true,
      title: SITE_NAME,
      /** Dark icons on a light bar so the clock/network sit on the same white as the header. */
      statusBarStyle: 'default',
    },
    ...(googleSiteVerification ? { verification: { google: googleSiteVerification } } : {}),
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  /** Default white first — some WebViews ignore media-query theme-color and keep a native green bar. */
  themeColor: [
    { color: '#ffffff' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#1c1c1e' },
  ],
  viewportFit: 'cover',
};

/** Server-only: set `DISABLE_THIRD_PARTY_TAGS=1` in Coolify to stop GTM/GA without rebuilding the image. */
function thirdPartyTagsDisabled(): boolean {
  return process.env.DISABLE_THIRD_PARTY_TAGS === '1';
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getLocale();
  const initialMessages = getDictionary(locale);
  const offThirdParty = thirdPartyTagsDisabled();
  let geoSuggestFr = false;
  try {
    const h = await headers();
    geoSuggestFr = h.get('x-geo-fr') === '1';
  } catch {
    // static render outside request scope
  }

  return (
    <html lang={locale} className={fontClassName} suppressHydrationWarning>
      <body className="min-h-[100dvh] min-h-screen bg-[var(--bg)] font-sans antialiased">
        {/* Runs before first paint so the saved light/dark choice never flashes. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: `window.__BR_FREE_VIP__=${isFreeVipEnabled()};` }} />
        {!offThirdParty && <GoogleTagManagerNoScript />}
        <JsonLdScript />
        <PathBreadcrumbJsonLd />
        <ThirdPartyTags disabled={offThirdParty} />
        <AnalyticsBeacon />
        <QueryProvider>
          <AppFeedbackProvider>
            <LanguageProvider initialLocale={locale} initialMessages={initialMessages}>
              <CurrencyProvider>
                <SlipCartProvider>
                  <SkipToMainContent />
                  <div
                    id="main-content"
                    tabIndex={-1}
                    className="min-h-[100dvh] min-h-screen min-w-0 max-w-full pb-[calc(6rem+env(safe-area-inset-bottom,0px))] lg:pb-0"
                  >
                    {children}
                  </div>
                  <MobileBottomNav />
                  <LocaleSuggestionBanner geoSuggestFr={geoSuggestFr} />
                  <RateAppPrompt />
                  <WebViewStatusBarSync />
                  <ThemeSync />
                </SlipCartProvider>
              </CurrencyProvider>
            </LanguageProvider>
          </AppFeedbackProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
