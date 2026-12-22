/** True when sync stored API-Sports missing-team fallbacks instead of real clubs. */
export function isPlaceholderTeamNames(home: string | null | undefined, away: string | null | undefined): boolean {
  return (home ?? '').trim() === 'Home' && (away ?? '').trim() === 'Away';
}

/** Extract team names from API response - handles various response structures */
export function extractTeamNames(item: any): { home: string; away: string } {
  const home =
    item?.teams?.home?.name ??
    item?.teams?.home?.team?.name ??
    item?.fixture?.teams?.home?.name ??
    '';
  const away =
    item?.teams?.away?.name ??
    item?.teams?.away?.team?.name ??
    item?.fixture?.teams?.away?.name ??
    '';
  return {
    home: typeof home === 'string' && home.trim() ? home.trim() : 'Home',
    away: typeof away === 'string' && away.trim() ? away.trim() : 'Away',
  };
}

type RawQuery = (sql: string, params?: unknown[]) => Promise<unknown>;

/**
 * Picks keep the "Home vs Away" text captured at creation; once the fixture is backfilled with
 * real clubs, rewrite those pick labels and their coupon titles so placeholders never stay public.
 */
export async function repairPlaceholderPickLabels(query: RawQuery): Promise<void> {
  await query(
    `UPDATE accumulator_tickets t
     SET title = REPLACE(t.title, 'Home vs Away', f.home_team_name || ' vs ' || f.away_team_name)
     FROM accumulator_picks p
     JOIN fixtures f ON f.id = p.fixture_id
     WHERE p.accumulator_id = t.id
       AND p.match_description = 'Home vs Away'
       AND t.title LIKE '%Home vs Away%'
       AND NOT (f.home_team_name = 'Home' AND f.away_team_name = 'Away')`,
  );
  await query(
    `UPDATE accumulator_picks p
     SET match_description = f.home_team_name || ' vs ' || f.away_team_name
     FROM fixtures f
     WHERE f.id = p.fixture_id
       AND p.match_description = 'Home vs Away'
       AND NOT (f.home_team_name = 'Home' AND f.away_team_name = 'Away')`,
  );
}
