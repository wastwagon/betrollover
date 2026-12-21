import type { Metadata } from 'next';
import Link from 'next/link';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { AppFooter } from '@/components/AppFooter';
import { PageHeader } from '@/components/PageHeader';
import { DiscoverFamilyNav } from '@/components/DiscoverFamilyNav';
import { EducationRelatedLinks } from '@/components/EducationRelatedLinks';
import { localizedUrl, seoAlternates } from '@/lib/site-config';
import { getLocale, buildT } from '@/lib/i18n';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const t = buildT(locale);
  const title = t('guides.meta_title');
  const description = t('guides.meta_desc');
  return {
    title,
    description,
    alternates: seoAlternates('/guides', locale),
    openGraph: {
      url: localizedUrl('/guides', locale),
      title,
      description,
    },
  };
}

export default async function GuidesIndexPage() {
  const locale = await getLocale();
  const t = buildT(locale);
  const GUIDES = [
    {
      href: '/guides/what-is-rollover-in-betting',
      title:
        locale === 'fr'
          ? 'Qu’est-ce que le rollover dans les paris football ?'
          : 'What Is Rollover in Betting? (1.20–2.00 Odds 7-Day Guide)',
      summary:
        locale === 'fr'
          ? 'Comment fonctionne une relance sur 7 jours, quelles bandes de cotes choisir et comment gérer le risque.'
          : 'How a 7-day rollover works across 1.10, 1.20, 1.50, and 2.00 odds, plus honest risk rules and today’s public board.',
    },
    {
      href: '/guides/how-1x2-predictions-work',
      title:
        locale === 'fr'
          ? 'Pronostic 1X2 Football : Guide Complet & Double Chance'
          : 'How 1X2 Football Predictions Work (1X2 vs Double Chance)',
      summary:
        locale === 'fr'
          ? 'Comprendre le marché 1X2 (1, Nul X, 2), quand utiliser la Double Chance et comment juger un pronostiqueur.'
          : 'Learn 1X2 match-winner markets, when Double Chance reduces variance, and how to judge verified 1X2 tipsters.',
    },
    {
      href: '/guides/purchase-protection',
      title: t('guides.escrow_card_title'),
      summary: t('guides.escrow_card_summary'),
    },
    {
      href: '/guides/ghana-free-tips-vs-protected',
      title: t('guides.ghana_vs_card_title'),
      summary: t('guides.ghana_vs_card_summary'),
    },
    {
      href: '/guides/evaluate-tipsters',
      title: t('guides.eval_card_title'),
      summary: t('guides.eval_card_summary'),
    },
    {
      href: '/guides/read-tipster-stats',
      title: t('guides.stats_card_title'),
      summary: t('guides.stats_card_summary'),
    },
    {
      href: '/guides/how-accumulators-settle',
      title: t('guides.acca_card_title'),
      summary: t('guides.acca_card_summary'),
    },
    {
      href: '/guides/free-and-paid-picks',
      title: t('guides.free_card_title'),
      summary: t('guides.free_card_summary'),
    },
    {
      href: '/guides/leaderboard-ranking',
      title: t('guides.board_card_title'),
      summary: t('guides.board_card_summary'),
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <UnifiedHeader />
      <main className="section-ux-page-narrow w-full min-w-0">
        <PageHeader
          label={t('guides.label')}
          title={t('guides.title')}
          tagline={t('guides.tagline')}
        />
        <DiscoverFamilyNav current="guides" />
        <EducationRelatedLinks current="guides" />

        <div className="ios-grouped-section overflow-hidden divide-y divide-[var(--separator)]">
          {GUIDES.map((g) => (
            <article key={g.href} className="bg-[var(--card)] px-4 py-4 sm:px-5 sm:py-4.5">
              <h2 className="text-[17px] font-semibold tracking-tight text-[var(--text)]">{g.title}</h2>
              <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--text-muted)]">{g.summary}</p>
              <Link
                href={g.href}
                className="mt-3 inline-flex min-h-[44px] items-center text-[15px] font-semibold text-[var(--primary)]"
              >
                {t('guides.read')}
              </Link>
            </article>
          ))}
        </div>

        <p className="mt-6 text-sm text-[var(--text-muted)]">
          {t('guides.library_note')}{' '}
          <Link href="/resources" className="font-semibold text-[var(--primary)] hover:underline">
            {t('guides.library_link')}
          </Link>
          {' · '}
          <Link href="/buy-football-tips" className="font-semibold text-[var(--primary)] hover:underline">
            {t('buy.nav')}
          </Link>
        </p>
      </main>
      <AppFooter />
    </div>
  );
}
