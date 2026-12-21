import type { Metadata } from 'next';
import Link from 'next/link';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { AppFooter } from '@/components/AppFooter';
import { PageHeader } from '@/components/PageHeader';
import { FaqJsonLd } from '@/components/FaqJsonLd';
import { BreadcrumbJsonLd } from '@/components/BreadcrumbJsonLd';
import { DiscoverFamilyNav } from '@/components/DiscoverFamilyNav';
import { GuideFaqList, GuidePanel, GuideStack, GuideStep } from '@/components/education/GuideChrome';
import { buttonClassName } from '@/components/ui/button-styles';
import { FREE_VIP_HREF, isFreeVipEnabled } from '@/lib/free-vip';
import { localizedUrl, seoAlternates } from '@/lib/site-config';
import { getLocale } from '@/lib/i18n';

const GUIDE_PATH = '/guides/what-is-rollover-in-betting';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const isFr = locale === 'fr';
  const title = isFr
    ? 'Qu’est-ce que le rollover dans les paris sportifs ? Guide 7 jours'
    : 'What Is Rollover in Betting? 1.20, 1.50 & 2 Odds 7-Day Guide';
  const description = isFr
    ? 'Comprenez la stratégie de rollover (relance) en football : cotes 1.20, 1.50 ou 2.00, exemple sur 7 jours, gestion du risque et accès au tableau rollover gratuit.'
    : 'Plain-English guide to rollover betting in football: how 1.10, 1.20, 1.50, and 2.00 odds rollovers work over 7 days, honest risk rules, and free daily rollover picks.';
  return {
    title,
    description,
    keywords: isFr
      ? ['rollover paris sportifs', 'stratégie relance 7 jours', 'rollover cote 1.20', 'rollover cote 2', 'pronostic rollover gratuit']
      : [
          'what is rollover in betting',
          'rollover betting strategy',
          '1.20 odds rollover strategy',
          '1.5 odds rollover',
          '2 odds rollover',
          '7 day rollover betting tips',
        ],
    alternates: seoAlternates(GUIDE_PATH, locale),
    openGraph: {
      url: localizedUrl(GUIDE_PATH, locale),
      title,
      description,
      type: 'article',
      images: [{ url: '/og-image.png', width: 1200, height: 630, alt: title }],
    },
    robots: { index: true, follow: true },
  };
}

export default async function WhatIsRolloverGuidePage() {
  const locale = await getLocale();
  const isFr = locale === 'fr';
  const freeVipOn = isFreeVipEnabled();

  const faqs = isFr
    ? [
        {
          question: 'Qu’est-ce qu’un rollover (relance) dans les paris football ?',
          answer:
            'Un rollover consiste à démarrer avec une petite mise fixe (par exemple 100 GHS) sur une sélection courte du jour, puis à réinvestir le retour sur la journée suivante pendant un nombre de jours fixé (souvent 7 jours) avant d’encaisser.',
        },
        {
          question: 'Quelle cote choisir : 1.10, 1.20, 1.50 ou 2.00 ?',
          answer:
            'Plus la cote est basse (1.10 à 1.30), plus le taux de réussite quotidien est élevé mais la croissance est lente. Entre 1.50 et 2.00, la progression sur 7 jours est rapide mais une seule perte coupe la série.',
        },
        {
          question: 'Que se passe-t-il si un jour du rollover perd ?',
          answer:
            'La série s’arrête immédiatement et repart au Jour 1 avec la mise de départ initiale. Ne doublez jamais la mise pour tenter de récupérer une perte.',
        },
        {
          question: 'Où voir le rollover du jour gratuitement ?',
          answer:
            'Sur le tableau Relance 7 jours de BetRollover (/rollover), chaque ticket est verrouillé avant le coup d’envoi et l’historique gagné/perdu reste entièrement public.',
        },
      ]
    : [
        {
          question: 'What is rollover in football betting?',
          answer:
            'A rollover starts with a small fixed starting stake (for example GHS 100) on one short, disciplined pick for Day 1. If it wins, you roll the return onto Day 2 and repeat until your target day (such as Day 7), then take profit and restart.',
        },
        {
          question: 'Which odds band works best: 1.10, 1.20, 1.50, or 2.00 odds?',
          answer:
            'Lower odds (1.10–1.30) win more days in a row but compound slowly and still lose if a surprise result happens. Mid-range odds (1.50–2.00) grow faster over 7 days, so keeping the starting stake small and banking profit on Day 7 matters.',
        },
        {
          question: 'What happens if one day in the rollover loses?',
          answer:
            'One loss ends that cycle. You reset to Day 1 with your original small starting stake — never chase losses by increasing your stake.',
        },
        {
          question: 'Is a rollover guaranteed to win?',
          answer:
            'No. No football tip is guaranteed. BetRollover locks every 7-Day Rollover pick before kickoff and keeps every won and lost day public so you can inspect the real record first. 18+.',
        },
      ];

  const pageTitle = isFr
    ? 'Qu’est-ce que le rollover dans les paris football ?'
    : 'What Is Rollover in Betting?';

  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <FaqJsonLd faqs={faqs} />
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', url: localizedUrl('/', locale) },
          { name: isFr ? 'Guides' : 'Guides', url: localizedUrl('/guides', locale) },
          { name: pageTitle, url: localizedUrl(GUIDE_PATH, locale) },
        ]}
      />
      <UnifiedHeader />
      <main className="section-ux-page-narrow w-full min-w-0">
        <PageHeader
          label={isFr ? 'Guide stratégie' : 'Strategy guide'}
          title={pageTitle}
          tagline={
            isFr
              ? 'Comment fonctionne une relance sur 7 jours (cotes 1.20, 1.50 et 2.00), comment gérer le risque et où suivre le tableau public.'
              : 'How a 7-day rollover works across 1.10, 1.20, 1.50, and 2.00 odds — with real risk rules and a public daily board.'
          }
        />
        <DiscoverFamilyNav current="guides" />

        <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 mb-6">
          <Link href="/rollover" className={buttonClassName({ className: 'min-h-[48px]' })}>
            {isFr ? 'Voir la Relance 7 jours du jour' : "See today's 7-Day Rollover"}
          </Link>
          {freeVipOn ? (
            <Link href={FREE_VIP_HREF} className={buttonClassName({ variant: 'secondary', className: 'min-h-[48px]' })}>
              {isFr ? 'Pronostics VIP gratuits' : "Today's Free VIP tips"}
            </Link>
          ) : null}
        </div>

        <GuideStack>
          <GuidePanel>
            <p className="text-[15px] leading-relaxed text-[var(--text-muted)]">
              {isFr
                ? 'Dans les paris football, un rollover (ou relance) consiste à faire fructifier une petite mise de départ étape par étape sur plusieurs jours au lieu de jouer un gros combiné risqué de 15 matchs en une seule fois. Chaque jour ne contient qu’une sélection courte (souvent 1 ou 2 matchs).'
                : 'In football betting, a rollover means compounding a small starting stake step by step across consecutive days instead of chasing a risky 15-leg ticket in one afternoon. Each day focuses on one short, disciplined selection (usually 1 or 2 matches).'}
            </p>
          </GuidePanel>

          <GuideStep index="1" title={isFr ? 'Choisir une bande de cote réaliste (1.20, 1.50 ou 2.00)' : 'Pick a realistic odds band (1.10, 1.20, 1.50, or 2.00)'}>
            <p>
              {isFr
                ? 'Les cotes 1.10–1.20 visent la régularité mais demandent de nombreux jours gagnants d’affilée. Les cotes 1.50–2.00 (comme un combiné de deux matchs) accélèrent la progression sur 7 jours tout en gardant un nombre limité de sélections.'
                : '1.10–1.20 odds aim for steady daily hits, though one shock upset still ends the run. 1.50–2.00 odds (such as a tight two-fold) compound much faster across 7 days while avoiding long multi-match accumulators.'}
            </p>
          </GuideStep>

          <GuideStep index="2" title={isFr ? 'Exemple simple sur 7 jours (mise d’exemple : 100 GHS)' : 'Simple 7-day example (starting with GHS 100)'}>
            <p>
              {isFr
                ? 'Si vous démarrez avec 100 GHS sur une cote autour de 1.50 : Jour 1 gagnant donne 150 GHS, Jour 2 donne 225 GHS, Jour 3 donne 337 GHS… jusqu’au Jour 7 où le cycle se termine et où l’on met les gains de côté avant de repartir à 100 GHS.'
                : 'Start with a small amount you can afford to lose — say GHS 100 at around 1.50 odds. Day 1 wins -> GHS 150; Day 2 -> GHS 225; Day 3 -> GHS 337, rolling through Day 7. On Day 7 the cycle finishes, you bank the profit, and a fresh board restarts at Day 1.'}
            </p>
          </GuideStep>

          <GuideStep index="3" title={isFr ? 'La règle d’or : arrêter à la perte et ne jamais courir après' : 'The #1 rule: respect a cut and never chase losses'}>
            <p>
              {isFr
                ? 'Même les meilleurs pronostiqueurs connaissent des séries perdantes. Si un jour perd, la relance repart simplement au Jour 1 avec la petite mise de départ. BetRollover n’est pas un bookmaker et chaque pronostic reste informatif (18+).'
                : 'Every football tipster hits losing days. When a pick loses, the cycle cuts cleanly and restarts at Day 1 with your original small stake — never double up to recover. BetRollover is not a bookmaker; picks are informational only (18+).'}
            </p>
          </GuideStep>

          <GuideStep index="4" title={isFr ? 'Vérifier l’historique public avant de suivre' : 'Check the public settled record first'}>
            <p>
              {isFr ? (
                <>
                  Sur BetRollover, chaque ticket de la{' '}
                  <Link href="/rollover" className="font-semibold text-[var(--primary)] hover:underline">
                    Relance 7 jours
                  </Link>{' '}
                  est verrouillé avant le coup d’envoi et les jours gagnés comme perdus restent visibles sur notre{' '}
                  <Link href="/track-record" className="font-semibold text-[var(--primary)] hover:underline">
                    bilan public
                  </Link>
                  .
                </>
              ) : (
                <>
                  On BetRollover, every{' '}
                  <Link href="/rollover" className="font-semibold text-[var(--primary)] hover:underline">
                    7-Day Rollover pick
                  </Link>{' '}
                  locks before kickoff, and every won and lost cycle stays visible alongside our{' '}
                  <Link href="/track-record" className="font-semibold text-[var(--primary)] hover:underline">
                    public track record
                  </Link>
                  .
                </>
              )}
            </p>
          </GuideStep>

          <GuideFaqList title={isFr ? 'Questions fréquentes' : 'Frequently asked questions'} faqs={faqs} />
        </GuideStack>
      </main>
      <AppFooter />
    </div>
  );
}
