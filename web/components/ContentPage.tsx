'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { UnifiedHeader } from '@/components/UnifiedHeader';
import { AppFooter } from '@/components/AppFooter';
import { useT } from '@/context/LanguageContext';

import { getApiUrl } from '@/lib/site-config';

interface PageData {
  slug: string;
  title: string;
  content: string;
  metaDescription: string | null;
}

export function ContentPage({ slug, fallbackTitle }: { slug: string; fallbackTitle: string }) {
  const t = useT();
  const [page, setPage] = useState<PageData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${getApiUrl()}/pages/${slug}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setPage)
      .catch(() => setPage(null))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
        <UnifiedHeader />
        <div className="flex items-center justify-center py-24 w-full min-w-0">
          <div className="w-10 h-10 rounded-full border-2 border-[var(--primary)] border-t-transparent animate-spin" />
        </div>
      </div>
    );
  }

  if (!page) {
    return (
      <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
        <UnifiedHeader />
        <div className="flex flex-col items-center justify-center py-24 px-6 w-full min-w-0">
          <h1 className="text-lg font-semibold text-[var(--text)]">{t('ui.page_not_found')}</h1>
          <Link href="/" className="mt-4 text-[var(--primary)] hover:underline">
            {t('ui.go_home')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] w-full min-w-0 max-w-full overflow-x-hidden">
      <UnifiedHeader />

      <main className="w-full min-w-0">
        <article className="section-ux-prose min-w-0">
          <h1 className="text-xl md:text-2xl font-semibold text-[var(--text)] mb-6">
            {page.title || fallbackTitle}
          </h1>
          <div className="prose prose-slate max-w-none min-w-0">
            <div className="text-[var(--text)] whitespace-pre-wrap leading-relaxed min-w-0">
              {page.content}
            </div>
          </div>
        </article>

        <div className="mt-16">
          <AppFooter />
        </div>
      </main>
    </div>
  );
}
