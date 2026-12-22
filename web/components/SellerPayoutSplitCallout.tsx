'use client';

import Link from 'next/link';
import { useT } from '@/context/LanguageContext';
import { Money } from '@/components/Money';

/** Tipster net share after platform fee on winning paid picks (matches Terms). */
export const TIPSTER_PAYOUT_SHARE = 0.7;
export const PLATFORM_FEE_SHARE = 0.3;

type SellerPayoutSplitCalloutProps = {
  priceGhs: number;
  className?: string;
  compact?: boolean;
};

/**
 * Clear 70/30 payout math before publishing a paid pick.
 */
export function SellerPayoutSplitCallout({
  priceGhs,
  className = '',
  compact = false,
}: SellerPayoutSplitCalloutProps) {
  const t = useT();
  const price = Math.max(0, Number(priceGhs) || 0);
  if (price <= 0) return null;

  const tipsterNet = price * TIPSTER_PAYOUT_SHARE;
  const platformFee = price * PLATFORM_FEE_SHARE;

  return (
    <aside
      className={`rounded-xl border border-[var(--primary)]/25 bg-[var(--primary-light)] ${
        compact ? 'px-3 py-2' : 'px-3.5 py-3'
      } min-w-0 ${className}`}
      aria-live="polite"
    >
      <p className={`font-semibold text-[var(--primary)] ${compact ? 'text-[11px]' : 'text-xs'}`}>
        {t('seller_payout.title')}
      </p>
      <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
        {t('seller_payout.body')}
      </p>
      <dl className="mt-2 grid grid-cols-3 gap-1.5 text-center">
        <div className="rounded-[var(--radius-sm)] bg-[var(--card)]/80 border border-[var(--separator)] px-1.5 py-1.5">
          <dt className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">{t('seller_payout.buyer_pays')}</dt>
          <dd className="text-xs font-bold text-[var(--text)] tabular-nums"><Money ghs={price} originalClassName="block text-[10px] font-normal text-[var(--text-muted)]" /></dd>
        </div>
        <div className="rounded-[var(--radius-sm)] bg-[var(--card)]/80 border border-[var(--primary)]/25 px-1.5 py-1.5">
          <dt className="text-[11px] uppercase tracking-wide text-[var(--primary)]">{t('seller_payout.you_get')}</dt>
          <dd className="text-xs font-bold text-[var(--primary)] tabular-nums"><Money ghs={tipsterNet} originalClassName="block text-[10px] font-normal text-[var(--text-muted)]" /></dd>
        </div>
        <div className="rounded-[var(--radius-sm)] bg-[var(--card)]/80 border border-[var(--accent)]/40 px-1.5 py-1.5">
          <dt className="text-[11px] uppercase tracking-wide text-[var(--accent)]">{t('seller_payout.platform')}</dt>
          <dd className="text-xs font-bold text-[var(--text)] tabular-nums"><Money ghs={platformFee} originalClassName="block text-[10px] font-normal text-[var(--text-muted)]" /></dd>
        </div>
      </dl>
      <p className="mt-1.5 text-[10px] text-[var(--text-muted)] leading-snug">
        {t('seller_payout.loss_note')}{' '}
        <Link href="/earnings" className="text-[var(--primary)] hover:underline font-medium">
          {t('seller_payout.earnings_link')}
        </Link>
      </p>
    </aside>
  );
}
