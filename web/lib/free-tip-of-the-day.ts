import { FOOTBALL_SPORT_KEY, isFootballOnlyDiscovery } from '@/lib/football-only-discovery';

export const FREE_TIP_OF_THE_DAY_LIMIT = 4;

export function freeTipOfTheDayQuery(limit = FREE_TIP_OF_THE_DAY_LIMIT): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (isFootballOnlyDiscovery()) params.set('sport', FOOTBALL_SPORT_KEY);
  return params.toString();
}

/** Ranked free tips shown under the pinned Free VIP slips. */
export const HOME_RANKED_FREE_TIP_LIMIT = 1;

/** Home shelf: every pinned Free VIP slip first, then the top ranked free tip. */
export function selectHomeTips<T extends object>(items: T[]): T[] {
  const isFreeVip = (item: T) => (item as { isFreeVip?: unknown }).isFreeVip === true;
  const freeVip = items.filter(isFreeVip);
  const ranked = items.filter((item) => !isFreeVip(item)).slice(0, HOME_RANKED_FREE_TIP_LIMIT);
  return [...freeVip, ...ranked];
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
