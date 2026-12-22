'use client';

import { isApiSportsThumbnail } from '@/lib/news-image';
import { useEffect, useState, Suspense } from 'react';
import { useLanguage, useT } from '@/context/LanguageContext';
import { intlLocaleForLanguage } from '@/lib/intl-locale';
import Link from 'next/link';
import NewsImage from '@/components/NewsImage';
import { useSearchParams, useRouter } from 'next/navigation';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { PageHeader } from '@/components/PageHeader';
import { AppFooter } from '@/components/AppFooter';
import { AdSlot } from '@/components/AdSlot';
import { getApiUrl } from '@/lib/site-config';
import { SegmentedControl } from '@/components/ios/SegmentedControl';
import { DiscoverFamilyNav } from '@/components/DiscoverFamilyNav';
import { IconBook, IconMegaphone, IconClipboard, IconShield, IconChat, IconUsers } from '@/components/ios/icons';
import {
  CONTENT_SPORT_KEYS,
  SPORT_ICONS,
  SPORT_META,
  getContentSportLabel,
  isContentSportFilter,
  type ContentSport,
  type ContentSportFilter,
} from '@/lib/sports-content';

const NEWS_API = '/api/news';

type TabId = 'news' | 'guides';

type NewsCategory = 'news' | 'transfer_rumour' | 'confirmed_transfer' | 'gossip' | 'injury';

interface NewsArticle {
  id: number;
  slug: string;
  title: string;
  excerpt: string | null;
  category: NewsCategory;
  sport?: string;
  imageUrl: string | null;
  publishedAt: string | null;
}

interface ResourceCategory {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  level: string;
  items: { id: number; slug: string; title: string; excerpt: string | null; type: string; durationMinutes: number | null }[];
}

function getCategoryLabel(t: (k: string) => string, key: NewsCategory | 'all'): string {
  if (key === 'all') return t('common.all');
  const map: Record<string, string> = {
    news: 'news.category_news',
    transfer_rumour: 'news.category_transfer_rumour',
    confirmed_transfer: 'news.category_confirmed_transfer',
    injury: 'news.category_injury',
    gossip: 'news.category_gossip',
  };
  return t(map[key] ?? key);
}

function getLevelLabel(t: (k: string) => string, level: string): string {
  return t(`discover.level_${level}` as 'discover.level_beginner');
}

function getTypeLabel(t: (k: string) => string, type: string): string {
  if (['article', 'strategy', 'tool'].includes(type)) {
    return t(`discover.type_${type}` as 'discover.type_article');
  }
  return type.charAt(0).toUpperCase() + type.slice(1);
}

function DiscoverContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const t = useT();
  const tabParam = searchParams.get('tab');
  const sportParam = searchParams.get('sport') as ContentSportFilter | null;
  const initialTab: TabId = tabParam === 'guides' ? 'guides' : 'news';

  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [activeSport, setActiveSport] = useState<ContentSport>(sportParam ?? '');

  useEffect(() => {
    const t = tabParam === 'guides' ? 'guides' : 'news';
    setActiveTab(t);
  }, [tabParam]);

  const setTab = (tab: TabId) => {
    setActiveTab(tab);
    router.replace(`/discover?tab=${tab}${activeSport ? `&sport=${activeSport}` : ''}`, { scroll: false });
  };

  const handleSportChange = (sport: ContentSport) => {
    setActiveSport(sport);
    router.replace(`/discover?tab=${activeTab}${sport ? `&sport=${sport}` : ''}`, { scroll: false });
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <UnifiedHeader />
      <main className="section-ux-page-wide w-full min-w-0">
        <PageHeader
          label={t('nav.discover')}
          title={t('discover.title')}
          tagline={t('discover.subtitle')}
        />
        <DiscoverFamilyNav current="hub" />

        {/* SEO-rich static content */}
        <section className="mb-8 rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-6 md:p-8 min-w-0">
          <h2 className="text-base font-semibold text-[var(--text)] mb-3">{t('discover.hub_title')}</h2>
          <p className="text-[var(--text-muted)] leading-relaxed mb-4">
            {t('discover.hub_desc')}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 min-w-0">
            <Link
              href="/news"
              className="p-4 rounded-xl bg-[var(--bg)]/50 border border-[var(--separator)] hover:border-[var(--primary)]/50 transition-colors group"
            >
              <h3 className="font-semibold text-[var(--text)] mb-2 inline-flex items-center gap-2">
                <IconMegaphone className="w-4 h-4 text-[var(--primary)]" />
                {t('discover.news_transfers')}
              </h3>
              <p className="text-sm text-[var(--text-muted)] mb-2">{t('discover.news_transfers_desc')}</p>
              <span className="text-sm font-medium text-[var(--primary)] group-hover:underline">{t('discover.news_link')}</span>
            </Link>
            <Link
              href="/guides"
              className="p-4 rounded-xl bg-[var(--bg)]/50 border border-[var(--separator)] hover:border-[var(--primary)]/50 transition-colors group"
            >
              <h3 className="font-semibold text-[var(--text)] mb-2 inline-flex items-center gap-2">
                <IconClipboard className="w-4 h-4 text-[var(--primary)]" />
                {t('discover.howto_card_title')}
              </h3>
              <p className="text-sm text-[var(--text-muted)] mb-2">{t('discover.howto_card_desc')}</p>
              <span className="text-sm font-medium text-[var(--primary)] group-hover:underline">{t('discover.guides_link')}</span>
            </Link>
            <Link
              href="/learn"
              className="p-4 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/30 hover:border-[var(--primary)]/50 transition-colors group"
            >
              <h3 className="font-semibold text-[var(--text)] mb-2 inline-flex items-center gap-2">
                <IconBook className="w-4 h-4 text-[var(--primary)]" />
                {t('learn.card_title')}
              </h3>
              <p className="text-sm text-[var(--text-muted)] mb-2">{t('learn.card_desc')}</p>
              <span className="text-sm font-medium text-[var(--primary)] group-hover:underline">{t('learn.card_link')}</span>
            </Link>
            <Link
              href="/how-it-works#faq"
              className="p-4 rounded-xl bg-[var(--bg)]/50 border border-[var(--separator)] hover:border-[var(--primary)]/50 transition-colors group"
            >
              <h3 className="font-semibold text-[var(--text)] mb-2 inline-flex items-center gap-2">
                <IconShield className="w-4 h-4 text-[var(--primary)]" />
                {t('discover.platform_howto_title')}
              </h3>
              <p className="text-sm text-[var(--text-muted)] mb-2">{t('discover.platform_howto_desc')}</p>
              <span className="text-sm font-medium text-[var(--primary)] group-hover:underline">{t('discover.platform_howto_link')}</span>
            </Link>
          </div>

          {/* More — routes that are not News/Guides tabs or footer legal */}
          <div className="mt-6 pt-6 border-t border-[var(--separator)]">
            <h3 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">{t('discover.more')}</h3>
            <div className="flex flex-wrap gap-2">
              <Link href="/community" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg)]/50 border border-[var(--separator)] text-sm font-medium text-[var(--text)] hover:border-[var(--primary)]/50 hover:text-[var(--primary)] transition-colors">
                <IconChat className="w-4 h-4" />
                {t('nav.community')}
              </Link>
              <Link href="/about" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg)]/50 border border-[var(--separator)] text-sm font-medium text-[var(--text)] hover:border-[var(--primary)]/50 hover:text-[var(--primary)] transition-colors">
                <IconUsers className="w-4 h-4" />
                {t('nav.about')}
              </Link>
              <Link href="/responsible-gambling" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg)]/50 border border-[var(--separator)] text-sm font-medium text-[var(--text)] hover:border-[var(--primary)]/50 hover:text-[var(--primary)] transition-colors">
                <IconShield className="w-4 h-4" />
                {t('resp.headline')}
              </Link>
            </div>
          </div>
        </section>

        {/* Sport filter row — shared between tabs */}
        <div className="mb-6 w-full min-w-0 overflow-hidden">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-2">{t('news.filter_by_sport')}</p>
          <div className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1 scrollbar-hide -mx-1 px-1 touch-pan-x [-webkit-overflow-scrolling:touch]">
            {CONTENT_SPORT_KEYS.map((sfKey) => (
              <button
                key={sfKey || 'all'}
                type="button"
                onClick={() => handleSportChange(sfKey)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm font-medium border transition-all ${
                  activeSport === sfKey
                    ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                    : 'bg-[var(--card)] text-[var(--text-muted)] border-[var(--separator)] hover:border-[var(--primary)] hover:text-[var(--text)]'
                }`}
              >
                <span>{SPORT_ICONS[sfKey]}</span><span>{getContentSportLabel(t, sfKey)}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Tab switcher */}
        <div className="mb-8 w-full min-w-0">
          <SegmentedControl
            aria-label={t('discover.tab_news')}
            className="w-full max-w-md"
            options={[
              { value: 'news' as TabId, label: t('discover.tab_news') },
              { value: 'guides' as TabId, label: t('discover.tab_guides') },
            ]}
            value={activeTab}
            onChange={setTab}
          />
        </div>

        <div className="mb-6">
          <AdSlot zoneSlug="discover-full" fullWidth className="w-full max-w-3xl" />
        </div>

        <div className="flex flex-col lg:flex-row gap-8 min-w-0">
          <div className="flex-1 min-w-0">
            {activeTab === 'news' ? (
              <NewsTab sport={activeSport} />
            ) : (
              <GuidesTab sport={activeSport} />
            )}
          </div>
          <aside className="lg:w-72 flex-shrink-0">
            <div className="lg:sticky lg:top-24">
              <AdSlot zoneSlug={activeTab === 'news' ? 'news-sidebar' : 'resource-sidebar'} />
            </div>
          </aside>
        </div>
      </main>
      <AppFooter />
    </div>
  );
}

function NewsTab({ sport }: { sport: ContentSport }) {
  const t = useT();
  const { lang } = useLanguage();
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<NewsCategory | 'all'>('all');

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (activeCategory !== 'all') params.set('category', activeCategory);
    if (sport) params.set('sport', sport);
    const url = `${NEWS_API}${params.toString() ? `?${params}` : ''}`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setArticles(
          list.map((a: Record<string, unknown>): NewsArticle => ({
            id: Number(a.id) || 0,
            slug: String(a.slug ?? ''),
            title: String(a.title ?? ''),
            excerpt: a.excerpt != null ? String(a.excerpt) : null,
            category: (a.category as NewsCategory) ?? 'news',
            sport: a.sport != null ? String(a.sport) : undefined,
            imageUrl: a.imageUrl != null || a.image_url != null ? String(a.imageUrl ?? a.image_url ?? '') : null,
            publishedAt: a.publishedAt != null || a.published_at != null ? String(a.publishedAt ?? a.published_at ?? '') : null,
          }))
        );
      })
      .catch(() => setArticles([]))
      .finally(() => setLoading(false));
  }, [activeCategory, sport]);

  const tabs: { key: NewsCategory | 'all'; label: string }[] = [
    { key: 'all', label: t('common.all') },
    { key: 'news', label: t('news.category_news') },
    { key: 'transfer_rumour', label: t('news.category_transfer_rumour') },
    { key: 'confirmed_transfer', label: t('news.category_confirmed_transfer') },
    { key: 'injury', label: t('news.category_injury') },
    { key: 'gossip', label: t('news.category_gossip') },
  ];

  const sportMeta = sport ? SPORT_META[sport] : null;

  return (
    <section>
      {/* Category sub-tabs */}
      <div className="mb-6 w-full min-w-0 overflow-hidden">
      <div className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1 scrollbar-hide -mx-1 px-1 touch-pan-x [-webkit-overflow-scrolling:touch]">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveCategory(tab.key)}
            className={`flex-shrink-0 px-4 py-2 rounded-sm font-medium text-sm transition-colors ${
              activeCategory === tab.key
                ? 'bg-[var(--primary)] text-white'
                : 'bg-[var(--card)] border border-[var(--separator)] text-[var(--text-muted)] hover:border-[var(--primary)]/50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      </div>

      {loading ? (
        <div className="space-y-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-xl bg-[var(--card)] border border-[var(--separator)] skeleton" />
          ))}
        </div>
      ) : articles.length === 0 ? (
        <div className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-12 text-center">
          <h3 className="text-base font-semibold text-[var(--text)] mb-2">{t('news.no_articles')}</h3>
          <p className="text-[var(--text-muted)] max-w-md mx-auto mb-4">
            {sport ? t('news.no_articles_filtered') : t('news.no_articles_default')}
          </p>
          {sport && (
            <p className="text-sm text-[var(--text-muted)] mb-4">
              <Link href={`/marketplace?sport=${sport}`} className="text-[var(--primary)] hover:underline">
                {t('news.browse_sport_picks', { sport: getContentSportLabel(t, sport) })}
              </Link>
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {articles.map((a) => {
            const articleSport =
              a.sport && isContentSportFilter(a.sport) ? a.sport : null;
            return (
              <Link
                key={a.id}
                href={`/news/${a.slug}`}
                className="block rounded-2xl bg-[var(--card)] border border-[var(--separator)] hover:border-[var(--primary)]/30 overflow-hidden transition-all card-hover"
              >
                <div className="flex flex-col sm:flex-row">
                  {a.imageUrl && (
                    <div className="sm:w-48 h-32 sm:h-auto flex-shrink-0 bg-[var(--bg)] relative">
                      <NewsImage src={a.imageUrl} alt="" width={192} height={128} className={isApiSportsThumbnail(a.imageUrl) ? 'w-full h-full object-contain p-2' : 'w-full h-full object-cover'} unoptimized />
                    </div>
                  )}
                  <div className="p-6 flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="text-xs font-medium text-[var(--primary)] uppercase">
                        {getCategoryLabel(t, a.category)}
                      </span>
                      {articleSport && !sport && (
                        <span className={`text-xs font-semibold ${SPORT_META[articleSport].color}`}>
                          {SPORT_META[articleSport].icon} {getContentSportLabel(t, articleSport)}
                        </span>
                      )}
                    </div>
                    <h2 className="text-xl font-semibold text-[var(--text)] mt-1">{a.title}</h2>
                    {a.excerpt && <p className="text-[var(--text-muted)] mt-2 line-clamp-2">{a.excerpt}</p>}
                    {a.publishedAt && (
                      <p className="text-sm text-[var(--text-muted)] mt-2">
                        {new Date(a.publishedAt).toLocaleDateString(intlLocaleForLanguage(lang), { day: 'numeric', month: 'short', year: 'numeric' })}
                      </p>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

function GuidesTab({ sport }: { sport: ContentSport }) {
  const t = useT();
  const [categories, setCategories] = useState<ResourceCategory[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const params = sport ? `?sport=${encodeURIComponent(sport)}` : '';
    fetch(`${getApiUrl()}/resources/categories${params}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setCategories(Array.isArray(data) ? data : []))
      .catch(() => setCategories([]))
      .finally(() => setLoading(false));
  }, [sport]);

  const sportMeta = sport ? SPORT_META[sport] : null;
  const visibleCategories = categories.filter((cat) => (cat.items?.length ?? 0) > 0);

  if (loading) {
    return (
      <div className="space-y-8">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-48 rounded-xl bg-[var(--card)] border border-[var(--separator)] skeleton" />
        ))}
      </div>
    );
  }

  if (visibleCategories.length === 0) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-[var(--separator)] bg-[var(--card)] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-sm text-[var(--text-muted)] min-w-0">{t('discover.library_vs_howtos')}</p>
          <Link href="/guides" className="text-sm font-semibold text-[var(--primary)] hover:underline shrink-0">
            {t('discover.open_howtos')}
          </Link>
        </div>
      <div className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-12 text-center">
        {sportMeta ? (
          <>
            <h3 className="text-base font-semibold text-[var(--text)] mb-2">
              {t('discover.no_guides_for_sport', { sport: getContentSportLabel(t, sport) })}
            </h3>
            <p className="text-[var(--text-muted)] max-w-md mx-auto mb-4">
              {t('discover.no_guides_for_sport_desc')}
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link href="/discover?tab=guides" className="text-sm font-semibold text-[var(--primary)] hover:underline">
                {t('discover.view_all_guides')}
              </Link>
              <Link href={`/marketplace?sport=${sport}`} className="text-sm font-semibold text-[var(--primary)] hover:underline">
                {t('news.browse_sport_picks', { sport: getContentSportLabel(t, sport) })}
              </Link>
            </div>
          </>
        ) : (
          <>
            <IconBook className="w-14 h-14 mx-auto mb-4 text-[var(--text-muted)] opacity-50" aria-hidden />
            <h3 className="text-base font-semibold text-[var(--text)] mb-2">{t('discover.guides_coming_generic')}</h3>
            <p className="text-[var(--text-muted)] max-w-md mx-auto">
              {t('discover.guides_coming_generic_desc')}
            </p>
          </>
        )}
      </div>
      </div>
    );
  }

  return (
    <section className="space-y-10">
      <div className="rounded-xl border border-[var(--separator)] bg-[var(--card)] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-sm text-[var(--text-muted)] min-w-0">{t('discover.library_vs_howtos')}</p>
        <Link href="/guides" className="text-sm font-semibold text-[var(--primary)] hover:underline shrink-0">
          {t('discover.open_howtos')}
        </Link>
      </div>
      {sportMeta && (
        <div className="rounded-xl bg-[var(--primary-light)]/30 border border-[var(--primary)]/20 p-4 flex flex-col sm:flex-row sm:items-center gap-3 min-w-0">
          <span className="text-2xl shrink-0">{sportMeta.icon}</span>
          <p className="text-sm text-[var(--text-muted)] min-w-0">
            {t('discover.guides_sport_banner', { sport: getContentSportLabel(t, sport) })}
          </p>
        </div>
      )}
      {visibleCategories.map((cat) => (
        <div key={cat.id} className="rounded-2xl bg-[var(--card)] border border-[var(--separator)] p-6 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 mb-6 min-w-0">
            <span className="px-3 py-1 rounded-sm text-sm font-medium bg-[var(--primary-light)] text-[var(--primary)] w-fit">
              {getLevelLabel(t, cat.level)}
            </span>
            <h2 className="text-xl font-semibold text-[var(--text)] min-w-0">{cat.name}</h2>
          </div>
          {cat.description && (
            <p className="text-[var(--text-muted)] mb-6">{cat.description}</p>
          )}
          {cat.items?.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">{t('discover.no_items')}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
              {cat.items?.map((item) => (
                <Link
                  key={item.id}
                  href={`/resources/${cat.slug}/${item.slug}`}
                  className="block p-4 rounded-xl border border-[var(--separator)] hover:border-[var(--primary)]/30 hover:bg-[var(--primary-light)]/20 transition-all"
                >
                  <span className="text-xs font-medium text-[var(--primary)]">
                    {getTypeLabel(t, item.type)}
                  </span>
                  <h3 className="font-semibold text-[var(--text)] mt-1">{item.title}</h3>
                  {item.excerpt && (
                    <p className="text-sm text-[var(--text-muted)] mt-1 line-clamp-2">{item.excerpt}</p>
                  )}
                  {item.durationMinutes && (
                    <p className="text-xs text-[var(--text-muted)] mt-2">
                      {t('discover.min_read', { n: String(item.durationMinutes) })}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

export default function DiscoverPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
        <UnifiedHeader />
        <main className="section-ux-page-wide w-full min-w-0">
          <div className="h-12 w-64 rounded-xl bg-[var(--card)] skeleton mb-6" />
          <div className="h-8 w-full rounded bg-[var(--card)] skeleton" />
        </main>
        <AppFooter />
      </div>
    }>
      <DiscoverContent />
    </Suspense>
  );
}
