'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useT } from '@/context/LanguageContext';
import { buttonClassName } from '@/components/ui/button-styles';

/** Avoid leaving crawlers on a bare 500 — offer recovery links (status may still be 500). */
export default function NewsArticleError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useT();
  useEffect(() => {
    console.error('News article render error', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-[var(--bg)] flex flex-col items-center justify-center px-4 text-center">
      <h1 className="text-lg font-semibold text-[var(--text)] mb-2">{t('news.article_error_title')}</h1>
      <p className="text-sm text-[var(--text-muted)] mb-6 max-w-md">
        {t('news.article_error_body')}
      </p>
      <div className="flex flex-wrap gap-3 justify-center">
        <button type="button" onClick={reset} className={buttonClassName({ variant: 'secondary' })}>
          {t('ui.try_again')}
        </button>
        <Link href="/news" className={buttonClassName()}>
          {t('news.all_news')}
        </Link>
      </div>
    </div>
  );
}
