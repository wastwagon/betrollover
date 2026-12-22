'use client';

import React from 'react';
import { useT } from '@/context/LanguageContext';

interface Props {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

function SectionErrorFallback({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-warm)] p-6 text-center">
      <p className="text-sm font-medium text-[var(--text)]">{t('ui.section_failed')}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 text-sm text-[var(--primary)] hover:underline"
      >
        {t('ui.try_again')}
      </button>
    </div>
  );
}

/**
 * Section-level error boundary. Use to wrap a part of the page so one failing
 * component doesn’t break the whole route. For route-level errors, Next.js
 * uses app/error.tsx.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error?.message, errorInfo?.componentStack);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <SectionErrorFallback onRetry={() => this.setState({ hasError: false, error: null })} />
      );
    }
    return this.props.children;
  }
}
