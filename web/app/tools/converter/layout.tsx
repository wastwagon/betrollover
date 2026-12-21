import type { Metadata } from 'next';
import { getLocale } from '@/lib/i18n';
import { localizedUrl, seoAlternates } from '@/lib/site-config';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const isFr = locale === 'fr';
  const title = isFr ? 'Convertisseur de devises GHS' : 'GHS Currency Converter';
  const description = isFr
    ? 'Convertissez le cedi ghanéen (GHS) vers les principales devises. Taux indicatifs uniquement — toutes les transactions BetRollover sont en GHS.'
    : 'Convert Ghana Cedi to major currencies. Reference rates only — BetRollover transactions are in GHS.';
  const url = localizedUrl('/tools/converter', locale);

  return {
    title,
    description,
    alternates: seoAlternates('/tools/converter', locale),
    openGraph: {
      url,
      title,
      description,
      locale: isFr ? 'fr_FR' : 'en',
    },
  };
}

export default function ConverterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
