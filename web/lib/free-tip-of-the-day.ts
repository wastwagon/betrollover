import { FOOTBALL_SPORT_KEY, isFootballOnlyDiscovery } from '@/lib/football-only-discovery';
import { isFreeVipEnabled } from '@/lib/free-vip';
import { isVipRosterUsername } from '@/lib/tipster-kind';

export const FREE_TIP_OF_THE_DAY_LIMIT = 4;

export function freeTipOfTheDayQuery(limit = FREE_TIP_OF_THE_DAY_LIMIT): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (isFootballOnlyDiscovery()) params.set('sport', FOOTBALL_SPORT_KEY);
  return params.toString();
}

/** Ranked free tips shown when Free VIP is off (standard "Free tips today" shelf). */
export const HOME_RANKED_FREE_TIP_LIMIT = 1;

function isMatchWinnerVipTip(item: object): boolean {
  const rec = item as { isFreeVip?: unknown; tipster?: { username?: string | null } | null };
  if (rec.isFreeVip !== true) return false;
  if (rec.tipster?.username) return isVipRosterUsername(rec.tipster.username);
  return true;
}

/**
 * Home shelf:
 * - Free VIP on: only Match Winner Tips (AccaSure1X2) coupons.
 * - Free VIP off: the top ranked free tip.
 */
export function selectHomeTips<T extends object>(items: T[]): T[] {
  if (isFreeVipEnabled()) {
    return items.filter(isMatchWinnerVipTip);
  }
  return items
    .filter((item) => (item as { isFreeVip?: unknown }).isFreeVip !== true)
    .slice(0, HOME_RANKED_FREE_TIP_LIMIT);
}

export function parseFreeTipItems<T extends { id: unknown } = Record<string, unknown> & { id: unknown }>(
  data: unknown,
): T[] {
  if (!data || typeof data !== 'object') return [];
  const items = (data as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  return items.filter(
    (item): item is T => !!item && typeof item === 'object' && 'id' in item,
  ) as T[];
}
