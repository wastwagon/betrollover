/**
 * Tipster record figures on a flat 1-unit stake per settled (won/lost) pick.
 * ROI (yield) = net profit ÷ units staked × 100, so profit = ROI × settled ÷ 100.
 */

function signed(n: number, digits: number): string {
  const rounded = Number(n.toFixed(digits));
  if (rounded === 0) return (0).toFixed(digits);
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(digits)}`;
}

export function tipsterProfitUnits(roi: number | null | undefined, settled: number): number {
  const r = Number(roi);
  if (!Number.isFinite(r) || settled <= 0) return 0;
  return (r * settled) / 100;
}

/** "+11.7%" */
export function formatRoiPercent(roi: number | null | undefined): string {
  const r = Number(roi);
  return `${signed(Number.isFinite(r) ? r : 0, 1)}%`;
}

/** "+26.3" (caller adds the "units" label) */
export function formatProfitUnits(roi: number | null | undefined, settled: number): string {
  return signed(tipsterProfitUnits(roi, settled), 1);
}
