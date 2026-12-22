'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useT } from '@/context/LanguageContext';
import { Button, buttonClassName } from '@/components/ui/Button';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useT();
  useEffect(() => {
    // Log to console or error reporting (e.g. Sentry) in dev/prod
    console.error('Route error:', error?.message || error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center px-6 py-12 w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="max-w-md w-full min-w-0 text-center space-y-6">
        <h1 className="text-xl font-bold text-[var(--text)]">{t('ui.error_title')}</h1>
        <p className="text-sm text-[var(--text-muted)]">
          {t('ui.error_body')}
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Button type="button" onClick={reset}>
            {t('ui.try_again')}
          </Button>
          <Link
            href="/"
            className={buttonClassName({ variant: 'secondary' })}
          >
            {t('ui.go_home')}
          </Link>
        </div>
      </div>
    </div>
  );
}
