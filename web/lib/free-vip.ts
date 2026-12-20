/**
 * Free VIP switch (mirrors backend/src/common/free-vip.ts).
 *
 * On (default): house VIP desks publish free coupons labelled "Free VIP", pinned in Tips of the Day,
 * and the paid house VIP checkout is hidden.
 * Set NEXT_PUBLIC_FREE_VIP_ENABLED=false to restore the paid VIP plan.
 */

import { isVipDeskTipsterType, isVipRosterUsername } from '@/lib/tipster-kind';

function parseFlag(raw: string | undefined): boolean | null {
  if (raw === undefined || raw === '') return null;
  const v = raw.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'yes' || v === 'on') return true;
  if (v === '0' || v === 'false' || v === 'no' || v === 'off') return false;
  return null;
}

export function isFreeVipEnabled(): boolean {
  const publicFlag = parseFlag(process.env.NEXT_PUBLIC_FREE_VIP_ENABLED);
  if (publicFlag !== null) return publicFlag;
  const serverFlag = parseFlag(process.env.FREE_VIP_ENABLED);
  if (serverFlag !== null) return serverFlag;
  return true;
}

/** Public path for the Free VIP section (homepage Tips of the Day). */
export const FREE_VIP_HREF = '/#free-vip';

/** Free VIP desks: the VIP roster (AccaSure1X2) and the free Sure · Two-Fold desk. */
export function isFreeVipTipster(username?: string | null, tipsterType?: string | null): boolean {
  if (!isFreeVipEnabled()) return false;
  return isVipRosterUsername(username) || isVipDeskTipsterType(tipsterType);
}
