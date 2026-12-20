/**
 * Free VIP switch (mirrors web/lib/free-vip.ts).
 *
 * On (default): house VIP desks (AccaSure1X2 + free Sure · Two-Fold) publish open, free coupons
 * labelled "Free VIP", pinned at the top of Tips of the Day. The house VIP Monthly package is
 * kept inactive and AI coupons are free.
 *
 * Off (FREE_VIP_ENABLED=false): restores the paid house VIP plan and subscription gating.
 *
 * The admin switch (platform_flags.free_vip) overrides the env value at runtime.
 */

import { isVipRosterUsername } from '../config/vip-roster.config';
import { VIP_TIPSTER_TYPE } from '../config/vip-tipster.config';

function parseFlag(raw: string | undefined): boolean | null {
  if (raw === undefined || raw === '') return null;
  const v = raw.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'yes' || v === 'on') return true;
  if (v === '0' || v === 'false' || v === 'no' || v === 'off') return false;
  return null;
}

let runtimeOverride: boolean | null = null;

/** Set by FreeVipFlagService from platform_flags; null falls back to env. */
export function setFreeVipOverride(value: boolean | null): void {
  runtimeOverride = value;
}

export function isFreeVipEnvDefault(): boolean {
  const flag = parseFlag(process.env.FREE_VIP_ENABLED);
  if (flag !== null) return flag;
  const publicFlag = parseFlag(process.env.NEXT_PUBLIC_FREE_VIP_ENABLED);
  if (publicFlag !== null) return publicFlag;
  return true;
}

export function isFreeVipEnabled(): boolean {
  if (runtimeOverride !== null) return runtimeOverride;
  return isFreeVipEnvDefault();
}

/** House VIP slips are subscription-gated only while Free VIP is off. */
export function isHouseVipGated(): boolean {
  return !isFreeVipEnabled();
}

/** Free VIP desks: the VIP roster (AccaSure1X2) and the free Sure · Two-Fold desk. */
export function isFreeVipTipster(username?: string | null, tipsterType?: string | null): boolean {
  if (!isFreeVipEnabled()) return false;
  return isVipRosterUsername(username) || tipsterType === VIP_TIPSTER_TYPE;
}
