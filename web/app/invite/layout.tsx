import type { Metadata } from 'next';
import { localizedUrl, seoAlternates } from '@/lib/site-config';
import { getLocale, serverT } from '@/lib/i18n';
import { formatGhs } from '@/lib/currency';
import { REFERRAL_REWARD_GHS } from '@/lib/referral';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return {
    title: serverT('invite.title', locale),
    description: serverT('invite.invite_desc', locale, { amount: formatGhs(REFERRAL_REWARD_GHS, locale) }),
    alternates: seoAlternates('/invite', locale),
    openGraph: {
      url: localizedUrl('/invite', locale),
      title: serverT('seo.invite_og_title', locale),
      description: serverT('seo.invite_og_desc', locale),
    },
    robots: { index: false, follow: true },
  };
}

export default function InviteLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
