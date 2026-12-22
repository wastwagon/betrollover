import type { Metadata } from 'next';
import Link from 'next/link';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { AppFooter } from '@/components/AppFooter';
import { PageHeader } from '@/components/PageHeader';
import { BreadcrumbJsonLd } from '@/components/BreadcrumbJsonLd';
import { EducationRelatedLinks } from '@/components/EducationRelatedLinks';
import { localizedUrl, seoAlternates, SITE_NAME } from '@/lib/site-config';
import { getLocale } from '@/lib/i18n';
import { localizeHref } from '@/lib/locale-path';

const GUIDE_PATH = '/guides/how-1x2-predictions-work';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const isFr = locale === 'fr';
  const title = isFr
    ? 'Pronostic 1X2 Football : Guide Complet & Double Chance'
    : 'Sure 1X2 Football Predictions Explained (1X2 vs Double Chance Guide)';
  const description = isFr
    ? 'Comprenez le marché 1X2 au football (1, Nul X, 2), quand utiliser la Double Chance (1X, X2, 12) et comment vérifier les pronostics réglés sur BetRollover.'
    : 'Learn how 1X2 football predictions work (Home 1, Draw X, Away 2), when Double Chance reduces variance, and how to judge verified 1X2 tipsters on BetRollover.';
  const url = localizedUrl(GUIDE_PATH, locale);

  return {
    title,
    description,
    alternates: seoAlternates(GUIDE_PATH, locale),
    openGraph: {
      type: 'article',
      url,
      title,
      description,
      locale: isFr ? 'fr_FR' : 'en',
    },
  };
}

export default async function How1x2PredictionsWorkPage() {
  const locale = await getLocale();
  const isFr = locale === 'fr';
  const canonical = localizedUrl(GUIDE_PATH, locale);

  const faqs = isFr
    ? [
        {
          q: 'Que signifie 1X2 dans un pronostic football ?',
          a: '1 signifie victoire de l’équipe à domicile, X signifie match nul, et 2 signifie victoire de l’équipe à l’extérieur à la fin des 90 minutes réglementaires (hors prolongations).',
        },
        {
          q: 'Existe-t-il vraiment des pronostics 1X2 sûrs à 100 % ?',
          a: 'Non. Aucun match de football n’est garanti. Sur BetRollover, chaque pronostic 1X2 est réglé publiquement après le match pour évaluer la régularité réelle d’un pronostiqueur.',
        },
        {
          q: 'Quand préférer la Double Chance (1X ou X2) au 1X2 ?',
          a: 'Lorsque vous voulez couvrir deux issues sur trois (par exemple victoire à domicile ou match nul avec 1X) en échange d’une cote plus faible mais d’un risque réduit.',
        },
      ]
    : [
        {
          q: 'What does 1X2 mean in football predictions?',
          a: '1 means a Home win, X means a Draw, and 2 means an Away win at the end of 90 minutes plus stoppage time (excluding extra time or penalties).',
        },
        {
          q: 'Are there really 100% sure 1X2 predictions?',
          a: 'No football result is guaranteed. On BetRollover, every 1X2 pick is settled publicly against official full-time scores so you can judge real long-term accuracy instead of hype.',
        },
        {
          q: 'When should I use Double Chance (1X or X2) instead of straight 1X2?',
          a: 'Double Chance covers two of the three outcomes (for example, Home Win or Draw with 1X). You accept lower odds in exchange for eliminating the draw upset.',
        },
      ];

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: isFr
      ? 'Pronostic 1X2 Football : Guide Complet & Double Chance'
      : 'Sure 1X2 Football Predictions Explained (1X2 vs Double Chance Guide)',
    url: canonical,
    datePublished: '2026-12-21T00:00:00Z',
    dateModified: '2026-12-21T00:00:00Z',
    author: { '@type': 'Organization', name: SITE_NAME },
    publisher: { '@type': 'Organization', name: SITE_NAME },
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <BreadcrumbJsonLd
        items={[
          { name: SITE_NAME, url: localizedUrl('/', locale) },
          { name: isFr ? 'Guides' : 'Guides', url: localizedUrl('/guides', locale) },
          { name: isFr ? 'Pronostic 1X2 Football' : 'How 1X2 Predictions Work', url: canonical },
        ]}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />
      <UnifiedHeader />
      <main className="w-full min-w-0">
        <div className="section-ux-gutter py-8 sm:py-12 max-w-3xl mx-auto">
          <PageHeader
            label={isFr ? 'Guide Football' : 'Football Guide'}
            title={
              isFr
                ? 'Pronostic 1X2 Football : comment lire le marché 1X2 et la Double Chance'
                : 'How 1X2 Football Predictions Work (and When to Use Double Chance)'
            }
            tagline={
              isFr
                ? 'Le marché le plus populaire au football, expliqué simplement avec des critères vérifiables.'
                : 'The most popular football market explained clearly — plus how to evaluate verified 1X2 tipsters.'
            }
          />

          <article className="mt-8 space-y-6 text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6 space-y-3">
              <h2 className="text-lg font-bold text-[var(--text)]">
                {isFr ? '1. Que signifient 1, X et 2 ?' : '1. What 1, X, and 2 Mean'}
              </h2>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong className="text-[var(--text)]">1</strong> —{' '}
                  {isFr ? 'Victoire de l’équipe à domicile (90 min).' : 'Home team wins in 90 minutes.'}
                </li>
                <li>
                  <strong className="text-[var(--text)]">X</strong> —{' '}
                  {isFr ? 'Match nul à la fin du temps réglementaire.' : 'Draw at full time (90 minutes).'}
                </li>
                <li>
                  <strong className="text-[var(--text)]">2</strong> —{' '}
                  {isFr ? 'Victoire de l’équipe à l’extérieur (90 min).' : 'Away team wins in 90 minutes.'}
                </li>
              </ul>
            </section>

            <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6 space-y-3">
              <h2 className="text-lg font-bold text-[var(--text)]">
                {isFr ? '2. 1X2 classique vs Double Chance (1X, X2, 12)' : '2. Straight 1X2 vs Double Chance (1X, X2, 12)'}
              </h2>
              <p>
                {isFr
                  ? 'Le 1X2 classique paie mieux, mais un match nul de dernière minute fait perdre votre ticket. La Double Chance (1X = domicile ou nul, X2 = nul ou extérieur) réduit les surprises sur les matchs serrés et s’utilise souvent dans les relances à cotes modérées.'
                  : 'Straight 1X2 offers higher odds, but a late equalizer turns a home win into a loss. Double Chance (1X = Home or Draw, X2 = Draw or Away) absorbs tight draws and is commonly used in lower-odds rollover tickets.'}
              </p>
            </section>

            <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6 space-y-3">
              <h2 className="text-lg font-bold text-[var(--text)]">
                {isFr ? '3. Comment vérifier des pronostics 1X2 avant de suivre' : '3. How to Verify 1X2 Picks Before Following'}
              </h2>
              <p>
                {isFr
                  ? 'Ne vous fiez jamais aux captures d’écran. Consultez l’historique réglé public, le nombre de pronostics validés et le ROI. Sur BetRollover, chaque pronostic payant perdant est remboursé automatiquement sur votre portefeuille.'
                  : 'Never rely on cherry-picked screenshots. Check settled public history, sample size, and ROI. On BetRollover, every paid marketplace pick refunds automatically to your wallet if it loses.'}
              </p>
              <div className="pt-2 flex flex-wrap gap-2.5">
                <Link
                  href={localizeHref('/marketplace', locale)}
                  className="inline-flex items-center px-4 py-2 rounded-[var(--radius-sm)] bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-sm font-semibold transition-colors"
                >
                  {isFr ? 'Voir les pronostics du jour' : 'Browse today’s picks'}
                </Link>
                <Link
                  href={localizeHref('/rollover', locale)}
                  className="inline-flex items-center px-4 py-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--bg-warm)] text-[var(--text)] text-sm font-semibold transition-colors"
                >
                  {isFr ? 'Voir la Relance 7 jours' : 'Open 7-Day Rollover'}
                </Link>
                <Link
                  href={localizeHref('/track-record', locale)}
                  className="inline-flex items-center px-4 py-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--bg-warm)] text-[var(--text)] text-sm font-semibold transition-colors"
                >
                  {isFr ? 'Historique public' : 'Public Track Record'}
                </Link>
              </div>
            </section>

            <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-bold text-[var(--text)]">
                {isFr ? 'Questions fréquentes' : 'Frequently Asked Questions'}
              </h2>
              <div className="space-y-4">
                {faqs.map((f) => (
                  <div key={f.q}>
                    <h3 className="text-sm sm:text-base font-semibold text-[var(--text)]">{f.q}</h3>
                    <p className="mt-1 text-sm text-[var(--text-muted)]">{f.a}</p>
                  </div>
                ))}
              </div>
            </section>
          </article>

          <EducationRelatedLinks current="guides" />
        </div>
      </main>
      <AppFooter />
    </div>
  );
}
