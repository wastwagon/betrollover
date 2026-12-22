'use client';

import { useCurrency } from '@/context/CurrencyContext';

/**
 * A GHS amount shown in the visitor's display currency. When that differs from GHS,
 * the settled GHS figure follows in a muted, smaller span (wallets always settle in GHS).
 */
export function Money({
  ghs,
  signed = false,
  negative = false,
  showOriginal = true,
  originalClassName = 'ml-1 text-[0.75em] font-normal text-[var(--text-muted)] whitespace-nowrap',
}: {
  ghs: number | string | null | undefined;
  /** Prefix `+` / `−` based on the sign of `ghs`. */
  signed?: boolean;
  /** Force a `−` prefix (e.g. fees stored as positive numbers). */
  negative?: boolean;
  showOriginal?: boolean;
  originalClassName?: string;
}) {
  const { format } = useCurrency();
  const n = Number(ghs);
  const value = Number.isFinite(n) ? n : 0;
  const sign = negative ? '−' : signed && value !== 0 ? (value > 0 ? '+' : '−') : '';
  const { primary, original } = format(Math.abs(value), { showOriginal: showOriginal && value !== 0 });
  return (
    <>
      {sign}
      {primary}
      {original ? <span className={originalClassName}>({sign}{original})</span> : null}
    </>
  );
}
