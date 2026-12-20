/**
 * VIP / subscriptions feature flag (mirrors web/lib/subscriptions-enabled.ts).
 * Default: off. Set SUBSCRIPTIONS_ENABLED=true to re-enable.
 *
 * Independent (human) VIP packages can be paused without taking down the house Two-Fold desk:
 * HUMAN_VIP_PACKAGES_ENABLED=false
 *
 * While Free VIP is on, subscriptions stay hidden regardless of SUBSCRIPTIONS_ENABLED.
 * Pay-per-coupon marketplace sales by tipsters are unaffected.
 */

import { isFreeVipEnabled } from './free-vip';

function parseFlag(raw: string | undefined): boolean | null {
  if (raw === undefined || raw === '') return null;
  const v = raw.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'yes' || v === 'on') return true;
  if (v === '0' || v === 'false' || v === 'no' || v === 'off') return false;
  return null;
}

export function isSubscriptionsEnabled(): boolean {
  if (isFreeVipEnabled()) return false;
  const flag = parseFlag(process.env.SUBSCRIPTIONS_ENABLED);
  if (flag !== null) return flag;
  const publicFlag = parseFlag(process.env.NEXT_PUBLIC_SUBSCRIPTIONS_ENABLED);
  if (publicFlag !== null) return publicFlag;
  return false;
}

/** Human/independent VIP plans. Default on whenever subscriptions are on. */
export function isHumanVipPackagesEnabled(): boolean {
  if (!isSubscriptionsEnabled()) return false;
  const flag = parseFlag(process.env.HUMAN_VIP_PACKAGES_ENABLED);
  if (flag !== null) return flag;
  const publicFlag = parseFlag(process.env.NEXT_PUBLIC_HUMAN_VIP_PACKAGES_ENABLED);
  if (publicFlag !== null) return publicFlag;
  return true;
}
