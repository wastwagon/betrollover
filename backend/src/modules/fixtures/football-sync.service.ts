import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Between, Repository } from 'typeorm';
import { safeJson } from '../../common/fetch-json.util';
import {
  API_SPORTS_RETRY_MAX_ATTEMPTS,
  fetchApiSportsJsonWithRetry,
} from '../../common/fetch-with-429-retry.util';
import { Fixture } from './entities/fixture.entity';
import { League } from './entities/league.entity';
import { EnabledLeague } from './entities/enabled-league.entity';
import { ApiSettings } from '../admin/entities/api-settings.entity';
import { OddsSyncService } from './odds-sync.service';
import { SyncLockService } from './sync-lock.service';

import { getSportApiBaseUrl } from '../../config/sports.config';
import { normalizeFixtureElapsed } from './fixture-status-elapsed.util';
import { extractHalftimeScores } from './fixture-halftime.util';
import { extractTeamNames, isPlaceholderTeamNames, repairPlaceholderPickLabels } from './fixture-team-names.util';
import {
  API_ODDS_CALL_DELAY_MS,
  getSyncDates,
  MAX_LEAGUE_BACKFILL_PER_RUN,
  SYNC_LOOKAHEAD_DAYS,
} from '../../config/api-limits.config';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Extract team logo URLs from API response (nullable - no break if missing) */
function extractTeamLogos(item: any): { home: string | null; away: string | null } {
  const home = item?.teams?.home?.logo ?? item?.teams?.home?.team?.logo ?? null;
  const away = item?.teams?.away?.logo ?? item?.teams?.away?.team?.logo ?? null;
  return {
    home: typeof home === 'string' && home.startsWith('http') ? home : null,
    away: typeof away === 'string' && away.startsWith('http') ? away : null,
  };
}

import { extractCountryCodesFromTeams } from '../../common/team-country.util';

/** Extract country codes from API (for internationals). Nullable. */
function extractCountryCodes(item: any): { home: string | null; away: string | null } {
  return extractCountryCodesFromTeams(item?.teams?.home, item?.teams?.away);
}

@Injectable()
export class FootballSyncService {
  private readonly logger = new Logger(FootballSyncService.name);
  private static readonly MAX_FIXTURE_PAGES_PER_DATE = 20;

  private shouldCleanupNoOddsFixtures(): boolean {
    const raw = (process.env.CLEANUP_NO_ODDS_FIXTURES || '').toLowerCase().trim();
    return raw === 'true' || raw === '1' || raw === 'yes';
  }

  constructor(
    @InjectRepository(Fixture)
    private fixtureRepo: Repository<Fixture>,
    @InjectRepository(League)
    private leagueRepo: Repository<League>,
    @InjectRepository(EnabledLeague)
    private enabledLeagueRepo: Repository<EnabledLeague>,
    @InjectRepository(ApiSettings)
    private apiSettingsRepo: Repository<ApiSettings>,
    private oddsSyncService: OddsSyncService,
    private syncLockService: SyncLockService,
  ) {}

  private async getKey(): Promise<string> {
    try {
      const apiSettings = await this.apiSettingsRepo.findOne({ 
        where: { id: 1 },
        select: ['apiSportsKey'], // Only select the column we need
      });
      return apiSettings?.apiSportsKey || process.env.API_SPORTS_KEY || '';
    } catch (error: any) {
      // Fallback to env var if database query fails
      this.logger.warn('Failed to get API key from database, using env var', error.message);
      return process.env.API_SPORTS_KEY || '';
    }
  }

  /**
   * Fetch fixtures for a specific date.
   * NOTE: On this API account/version, /fixtures rejects `page` and returns:
   *   { errors: { page: 'The Page field do not exist.' } }
   * so we intentionally do a single no-page call here.
   */
  private async fetchAllFixturesByDate(
    date: string,
    headers: Record<string, string>,
  ): Promise<any[]> {
    const url = `${getSportApiBaseUrl('football')}/fixtures?date=${date}`;
    const res = await fetch(url, { headers });
    const data = await safeJson<any>(res);
    if (data?.errors && Object.keys(data.errors).length > 0) {
      this.logger.warn(`API error for ${date}: ${JSON.stringify(data.errors)}`);
      return [];
    }
    return Array.isArray(data?.response) ? data.response : [];
  }

  /** Fetch all paginated odds rows for a specific date. */
  private async fetchAllOddsByDate(
    date: string,
    headers: Record<string, string>,
  ): Promise<any[]> {
    const base = `${getSportApiBaseUrl('football')}/odds?date=${date}`;
    const all: any[] = [];
    let page = 1;
    let totalPages = 1;
    let safety = 0;

    while (page <= totalPages && safety < FootballSyncService.MAX_FIXTURE_PAGES_PER_DATE) {
      safety++;
      if (safety > 1) {
        await sleep(API_ODDS_CALL_DELAY_MS);
      }

      const { ok, status, data, rateLimited } = await fetchApiSportsJsonWithRetry<any>(
        `${base}&page=${page}`,
        headers,
        {
          onRetry: ({ attempt, waitMs, reason }) => {
            this.logger.debug(
              `odds date=${date} page=${page}: ${reason}, waiting ${waitMs}ms before retry ${attempt + 1}/${API_SPORTS_RETRY_MAX_ATTEMPTS}`,
            );
          },
        },
      );

      if (!ok || rateLimited) {
        this.logger.warn(
          `Odds API error for ${date} page ${page}: HTTP ${status}` +
            (rateLimited ? ` after ${API_SPORTS_RETRY_MAX_ATTEMPTS} attempts` : ''),
        );
        break;
      }

      if (data?.errors && Object.keys(data.errors).length > 0) {
        this.logger.warn(`Odds API error for ${date} page ${page}: ${JSON.stringify(data.errors)}`);
        break;
      }
      const items = Array.isArray(data?.response) ? data.response : [];
      all.push(...items);
      const current = Number(data?.paging?.current || page);
      const total = Number(data?.paging?.total || 1);
      totalPages = Number.isFinite(total) && total > 0 ? total : 1;
      if (!data?.paging || current >= totalPages || items.length === 0) break;
      page = current + 1;
    }
    return all;
  }

  async sync(): Promise<{ fixtures: number; odds: number; leagues: number }> {
    const key = await this.getKey();
    if (!key) return { fixtures: 0, odds: 0, leagues: 0 };

    const headers = { 'x-apisports-key': key };
    let fixturesCount = 0;
    let oddsCount = 0;

    // 1. Get enabled league IDs
    const enabledLeagues = await this.enabledLeagueRepo.find({
      where: { isActive: true },
      select: ['apiId'],
    });
    const enabledLeagueIds = enabledLeagues.map(l => l.apiId);
    
    if (enabledLeagueIds.length === 0) {
      this.logger.warn('No enabled leagues found');
      return { fixtures: 0, odds: 0, leagues: 0 };
    }
    this.logger.log(`Sync: ${enabledLeagueIds.length} enabled leagues, key: ${key ? '***' + key.slice(-4) : 'MISSING'}`);

    // 2. Sync enabled leagues metadata: league + cup (so cups in enabled_leagues get fixtures)
    const [leagueRes, cupRes] = await Promise.all([
      fetch(`${getSportApiBaseUrl('football')}/leagues?type=league&current=true`, { headers }),
      fetch(`${getSportApiBaseUrl('football')}/leagues?type=cup&current=true`, { headers }),
    ]);
    const leagueData = await safeJson<any>(leagueRes);
    const cupData = await safeJson<any>(cupRes);
    const leagueList = leagueData.response || [];
    const cupList = cupData.response || [];
    const enabledSet = new Set(enabledLeagueIds);
    const seenIds = new Set<number>();

    for (const l of [...leagueList, ...cupList]) {
      const league = l.league;
      if (!league?.id || !enabledSet.has(league.id) || seenIds.has(league.id)) continue;
      seenIds.add(league.id);

      await this.leagueRepo.upsert(
        {
          apiId: league.id,
          name: league.name,
          country: league.country,
          logo: league.logo,
          season: l.seasons?.[0]?.year,
          syncedAt: new Date(),
        },
        ['apiId'],
      );
    }

    // 2b. Backfill league metadata for enabled leagues not returned as "current" (so dropdowns show all)
    const existingInDb = await this.leagueRepo.find({ where: { apiId: In(enabledLeagueIds) }, select: ['apiId'] });
    const existingIds = new Set(existingInDb.map((r) => r.apiId));
    const missingIds = enabledLeagueIds.filter((id) => !existingIds.has(id));
    const toFetch = missingIds.slice(0, MAX_LEAGUE_BACKFILL_PER_RUN);
    if (toFetch.length > 0) {
      this.logger.log(`Backfilling league metadata for ${toFetch.length} enabled leagues not in current API response`);
    }
    for (const apiId of toFetch) {
      try {
        const res = await fetch(`${getSportApiBaseUrl('football')}/leagues?id=${apiId}`, { headers });
        const data = await safeJson<any>(res);
        const items = data.response || [];
        const l = items[0];
        if (l?.league) {
          const league = l.league;
          await this.leagueRepo.upsert(
            {
              apiId: league.id,
              name: league.name,
              country: league.country,
              logo: league.logo,
              season: l.seasons?.[0]?.year,
              syncedAt: new Date(),
            },
            ['apiId'],
          );
        }
      } catch (err) {
        this.logger.warn(`Failed to fetch league ${apiId}: ${err}`);
      }
    }

    // 3. Fixture-first sync: get ALL fixtures for next N days (full global coverage)
    const dates = getSyncDates();

    this.logger.log(`Fixture-first sync for ${dates.length} days (UTC): ${dates[0]} to ${dates[dates.length - 1]}`);
    const result = await this.syncFixturesFirst(dates, headers, enabledLeagueIds);
    fixturesCount = result.fixtures;
    oddsCount = result.odds;

    return { fixtures: fixturesCount, odds: oddsCount, leagues: enabledLeagues.length };
  }

  /** Sync fixtures by date (full coverage), then odds for fixtures without odds */
  private async syncFixturesFirst(
    dates: string[],
    headers: Record<string, string>,
    enabledLeagueIds: number[],
  ): Promise<{ fixtures: number; odds: number }> {
    const enabledSet = new Set(enabledLeagueIds);
    let fixturesCount = 0;

    for (const date of dates) {
      const raw = await this.fetchAllFixturesByDate(date, headers);
      const items = raw.filter(
        (f: any) => f.league?.id && enabledSet.has(f.league.id),
      );
      if (raw.length > 0 && items.length === 0) {
        const sampleLeagueIds = raw.slice(0, 5).map((f: any) => f.league?.id).filter(Boolean);
        this.logger.warn(
          `Date ${date}: API returned ${raw.length} fixtures but 0 matched enabled leagues. ` +
          `Sample league IDs: ${sampleLeagueIds.join(',')}. ` +
          `Enabled count: ${enabledSet.size}. Has 162: ${enabledSet.has(162)}`,
        );
      }

      for (const f of items) {
          const fix = f.fixture;
          const league = f.league;
          let leagueDbId: number | null = null;
          if (league?.id) {
            const rec = await this.leagueRepo.findOne({ where: { apiId: league.id }, select: ['id'] });
            leagueDbId = rec?.id ?? null;
          }
          let { home: homeName, away: awayName } = extractTeamNames(f);
          let { home: homeLogo, away: awayLogo } = extractTeamLogos(f);
          let { home: homeCc, away: awayCc } = extractCountryCodes(f);
          const ht = extractHalftimeScores(f);
          // Never clobber real names with Home/Away fallbacks on re-sync.
          if (isPlaceholderTeamNames(homeName, awayName)) {
            const existing = await this.fixtureRepo.findOne({
              where: { apiId: fix.id },
              select: [
                'homeTeamName',
                'awayTeamName',
                'homeTeamLogo',
                'awayTeamLogo',
                'homeCountryCode',
                'awayCountryCode',
              ],
            });
            if (existing && !isPlaceholderTeamNames(existing.homeTeamName, existing.awayTeamName)) {
              homeName = existing.homeTeamName;
              awayName = existing.awayTeamName;
              homeLogo = existing.homeTeamLogo ?? homeLogo;
              awayLogo = existing.awayTeamLogo ?? awayLogo;
              homeCc = existing.homeCountryCode ?? homeCc;
              awayCc = existing.awayCountryCode ?? awayCc;
            }
          }
          await this.fixtureRepo.upsert(
            {
              apiId: fix.id,
              leagueId: leagueDbId,
              leagueName: league?.name,
              homeTeamName: homeName,
              awayTeamName: awayName,
              homeTeamLogo: homeLogo,
              awayTeamLogo: awayLogo,
              homeCountryCode: homeCc,
              awayCountryCode: awayCc,
              matchDate: new Date(fix.date),
              status: fix.status?.short || 'NS',
              homeScore: f.goals?.home ?? null,
              awayScore: f.goals?.away ?? null,
              statusElapsed: normalizeFixtureElapsed(fix.status?.short, fix.status?.elapsed),
              syncedAt: new Date(),
              ...(ht.htHomeScore != null && ht.htAwayScore != null
                ? { htHomeScore: ht.htHomeScore, htAwayScore: ht.htAwayScore }
                : {}),
            },
            ['apiId'],
          );
          fixturesCount++;
        }
    }

    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + SYNC_LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000);

    // Prefer /odds?date= (paginated) over N× /odds?fixture= — avoids RPM burn on empty responses.
    let oddsCount = 0;
    const acquiredOdds = await this.syncLockService.tryStartSync('odds');
    if (!acquiredOdds) {
      this.logger.warn(
        'Odds sync lock held elsewhere; skipping odds-by-date + no-odds cleanup this run (scheduled odds job will catch up)',
      );
    } else {
      const oddsFirst = await this.oddsSyncService.syncOddsFirst(dates);
      if (oddsFirst.fixtures > 0) {
        this.logger.log(
          `Odds-by-date synced ${oddsFirst.fixtures} fixture(s) and ${oddsFirst.odds} odd row(s), skipped ${oddsFirst.skipped}`,
        );
      }
      oddsCount = oddsFirst.fixtures;

      // Cleanup only under the odds lock so we never delete rows another odds writer still needs.
      if (this.shouldCleanupNoOddsFixtures()) {
        const removed = await this.deleteUpcomingFixturesWithoutOdds({ underOddsLock: true });
        if (removed > 0) this.logger.log(`Cleaned up ${removed} upcoming fixture(s) without odds`);
      } else {
        this.logger.debug('Skipped no-odds fixture cleanup (CLEANUP_NO_ODDS_FIXTURES is not enabled)');
      }
    }

    // Backfill: fix fixtures with "Home vs Away" by fetching details from API
    await this.backfillHomeAwayTeamNames(headers, now, sevenDaysLater);

    return { fixtures: fixturesCount, odds: oddsCount };
  }

  /**
   * Delete upcoming fixtures that have no odds and are not referenced by any accumulator pick.
   * Keeps the database lean (no fixtures without odds).
   *
   * Pass `{ underOddsLock: true }` when the caller already holds the odds sync lock.
   * Otherwise cleanup is skipped while odds sync is running (avoids FK races).
   */
  async deleteUpcomingFixturesWithoutOdds(opts?: { underOddsLock?: boolean }): Promise<number> {
    if (!this.shouldCleanupNoOddsFixtures()) return 0;
    if (!opts?.underOddsLock && (await this.syncLockService.isRunning('odds'))) {
      this.logger.debug('Skipping no-odds fixture cleanup (odds sync is running)');
      return 0;
    }

    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + SYNC_LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000);

    // Single-statement delete: re-check no-odds + no picks at delete time (closes select-then-delete TOCTOU).
    const deleted: Array<{ id: number }> = await this.fixtureRepo.manager.query(
      `
      DELETE FROM fixtures f
      WHERE f.status IN ('NS', 'TBD')
        AND f.match_date >= $1
        AND f.match_date <= $2
        AND NOT EXISTS (
          SELECT 1 FROM fixture_odds o WHERE o.fixture_id = f.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM accumulator_picks p WHERE p.fixture_id = f.id
        )
      RETURNING f.id
      `,
      [now, sevenDaysLater],
    );
    return Array.isArray(deleted) ? deleted.length : 0;
  }

  /**
   * Diagnostic: compare API-Sports response vs enabled leagues and DB.
   * Call from GET /fixtures/sync/diagnostic (admin). Uses same dates as sync.
   */
  async getSyncDiagnostic(): Promise<{
    ok: boolean;
    message?: string;
    dates: string[];
    apiTotalFixtures: number;
    apiFixturesWithOdds: number;
    apiCoveragePercent: number;
    apiEnabledLeagueFixturesWithOdds: number;
    apiEnabledCoveragePercent: number;
    apiLeagues: { apiId: number; name: string; country: string; fixtureCount: number }[];
    enabledLeagueIds: number[];
    enabledCount: number;
    inApiNotEnabled: { apiId: number; name: string; country: string; fixtureCount: number }[];
    dbUpcomingCount: number;
    dbWithoutOddsCount: number;
  }> {
    const key = await this.getKey();
    if (!key) {
      return {
        ok: false,
        message: 'API key missing. Set in Admin → Settings or API_SPORTS_KEY env.',
        dates: [],
        apiTotalFixtures: 0,
        apiFixturesWithOdds: 0,
        apiCoveragePercent: 0,
        apiEnabledLeagueFixturesWithOdds: 0,
        apiEnabledCoveragePercent: 0,
        apiLeagues: [],
        enabledLeagueIds: [],
        enabledCount: 0,
        inApiNotEnabled: [],
        dbUpcomingCount: 0,
        dbWithoutOddsCount: 0,
      };
    }
    const headers = { 'x-apisports-key': key };
    const dates = getSyncDates();
    const byLeague = new Map<number, { name: string; country: string; count: number }>();
    let apiTotal = 0;
    const apiFixtureIds = new Set<number>();
    const apiFixtureLeagueById = new Map<number, number>();
    const apiOddsFixtureIds = new Set<number>();
    for (const date of dates) {
      const raw = await this.fetchAllFixturesByDate(date, headers);
      const oddsRows = await this.fetchAllOddsByDate(date, headers);
      apiTotal += raw.length;
      for (const f of raw) {
        const fixtureId = f?.fixture?.id;
        if (typeof fixtureId === 'number') {
          apiFixtureIds.add(fixtureId);
          if (typeof f?.league?.id === 'number') apiFixtureLeagueById.set(fixtureId, f.league.id);
        }
        const league = f.league;
        if (!league?.id) continue;
        const id = league.id;
        if (!byLeague.has(id)) {
          byLeague.set(id, { name: league.name || '?', country: league.country || '', count: 0 });
        }
        const entry = byLeague.get(id)!;
        entry.count++;
      }
      for (const row of oddsRows) {
        const fixtureId = row?.fixture?.id;
        if (typeof fixtureId === 'number') apiOddsFixtureIds.add(fixtureId);
      }
    }
    const enabled = await this.enabledLeagueRepo.find({
      where: { isActive: true },
      select: ['apiId'],
    });
    const enabledIds = enabled.map((l) => l.apiId);
    const enabledSet = new Set(enabledIds);
    const apiFixturesWithOdds = [...apiFixtureIds].filter((id) => apiOddsFixtureIds.has(id)).length;
    const apiCoveragePercent =
      apiFixtureIds.size > 0 ? Number(((apiFixturesWithOdds / apiFixtureIds.size) * 100).toFixed(1)) : 0;
    const enabledFixtureIds = [...apiFixtureIds].filter((id) => enabledSet.has(apiFixtureLeagueById.get(id) || -1));
    const apiEnabledLeagueFixturesWithOdds = enabledFixtureIds.filter((id) => apiOddsFixtureIds.has(id)).length;
    const apiEnabledCoveragePercent =
      enabledFixtureIds.length > 0
        ? Number(((apiEnabledLeagueFixturesWithOdds / enabledFixtureIds.length) * 100).toFixed(1))
        : 0;
    const inApiNotEnabled = [...byLeague.entries()]
      .filter(([id]) => !enabledSet.has(id))
      .map(([apiId, info]) => ({ apiId, name: info.name, country: info.country, fixtureCount: info.count }))
      .sort((a, b) => b.fixtureCount - a.fixtureCount);
    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + SYNC_LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000);
    const [dbUpcomingCount, dbWithoutOddsCount] = await Promise.all([
      this.fixtureRepo.count({
        where: {
          status: In(['NS', 'TBD']),
          matchDate: Between(now, sevenDaysLater),
        },
      }),
      this.fixtureRepo
        .createQueryBuilder('f')
        .leftJoin('f.odds', 'o')
        .where("f.status IN ('NS', 'TBD')")
        .andWhere('f.match_date >= :now', { now })
        .andWhere('f.match_date <= :end', { end: sevenDaysLater })
        .andWhere('o.id IS NULL')
        .getCount(),
    ]);
    const apiLeagues = [...byLeague.entries()]
      .map(([apiId, info]) => ({ apiId, name: info.name, country: info.country, fixtureCount: info.count }))
      .sort((a, b) => b.fixtureCount - a.fixtureCount);
    return {
      ok: true,
      dates,
      apiTotalFixtures: apiTotal,
      apiFixturesWithOdds,
      apiCoveragePercent,
      apiEnabledLeagueFixturesWithOdds,
      apiEnabledCoveragePercent,
      apiLeagues,
      enabledLeagueIds: enabledIds,
      enabledCount: enabledIds.length,
      inApiNotEnabled,
      dbUpcomingCount,
      dbWithoutOddsCount,
    };
  }

  /**
   * Enable all leagues that appear in API-Sports fixtures for the sync date range.
   * Call from POST /fixtures/sync/enable-leagues-from-api (admin). Then run sync to pull fixtures + odds.
   */
  async enableLeaguesFromApi(): Promise<{
    ok: boolean;
    message?: string;
    added: number;
    alreadyEnabled: number;
    leagues: { apiId: number; name: string; country: string }[];
  }> {
    const key = await this.getKey();
    if (!key) {
      return {
        ok: false,
        message: 'API key missing. Set in Admin → Settings or API_SPORTS_KEY env.',
        added: 0,
        alreadyEnabled: 0,
        leagues: [],
      };
    }
    const headers = { 'x-apisports-key': key };
    const dates = getSyncDates();
    const byLeague = new Map<number, { name: string; country: string }>();
    for (const date of dates) {
      const raw = await this.fetchAllFixturesByDate(date, headers);
      for (const f of raw) {
        const league = f.league;
        if (!league?.id) continue;
        const id = league.id;
        if (!byLeague.has(id)) {
          byLeague.set(id, { name: league.name || '?', country: league.country || '' });
        }
      }
    }
    const existing = await this.enabledLeagueRepo.find({
      where: { isActive: true },
      select: ['apiId'],
    });
    const existingSet = new Set(existing.map((l) => l.apiId));
    const toAdd: { apiId: number; name: string; country: string }[] = [];
    for (const [apiId, info] of byLeague.entries()) {
      if (!existingSet.has(apiId)) {
        toAdd.push({ apiId, name: info.name, country: info.country });
      }
    }
    let added = 0;
    for (const item of toAdd) {
      try {
        await this.enabledLeagueRepo.upsert(
          {
            apiId: item.apiId,
            name: item.name,
            country: item.country || null,
            isActive: true,
          },
          ['apiId'],
        );
        added++;
      } catch (err) {
        this.logger.warn(`Failed to enable league ${item.apiId}: ${err}`);
      }
    }
    return {
      ok: true,
      added,
      alreadyEnabled: existingSet.size,
      leagues: toAdd,
    };
  }

  /** Fetch fixture details for "Home vs Away" placeholders and update with real team names. Callable standalone for admin. */
  async backfillHomeAwayTeamNames(
    headersOrNull?: Record<string, string> | null,
    now?: Date,
    sevenDaysLater?: Date,
  ): Promise<number> {
    const key = await this.getKey();
    if (!key) return 0;
    const headers = headersOrNull ?? { 'x-apisports-key': key };
    const n = now ?? new Date();
    const end = sevenDaysLater ?? new Date(n.getTime() + 30 * 24 * 60 * 60 * 1000);
    const placeholders = await this.fixtureRepo
      .createQueryBuilder('f')
      .where("f.homeTeamName = 'Home' AND f.awayTeamName = 'Away'")
      .andWhere("f.status IN ('NS', 'TBD')")
      .andWhere('f.match_date >= :now', { now: n })
      .andWhere('f.match_date <= :end', { end })
      .select(['f.id', 'f.apiId'])
      .getMany();
    if (placeholders.length === 0) {
      this.logger.debug('Backfill: no Home vs Away fixtures found');
      await this.repairPickLabels();
      return 0;
    }
    this.logger.log(`Backfill: found ${placeholders.length} Home vs Away fixture(s) to fix`);

    const apiIds = placeholders.map((f) => f.apiId);
    const chunks: number[][] = [];
    for (let i = 0; i < apiIds.length; i += 20) {
      chunks.push(apiIds.slice(i, i + 20));
    }

    let fixed = 0;
    for (const chunk of chunks) {
      try {
        // API-Sports batch endpoint: ids=ID1-ID2-... (max 20), not id=comma-list.
        const res = await fetch(
          `${getSportApiBaseUrl('football')}/fixtures?ids=${chunk.join('-')}`,
          { headers },
        );
        if (!res.ok) {
          this.logger.warn(`Backfill fixtures batch failed: HTTP ${res.status}`);
          continue;
        }
        const data = await safeJson<any>(res);
        const items = data?.response || [];
        if (items.length === 0) {
          this.logger.warn(`Backfill: empty response for ${chunk.length} id(s)`);
        }
        for (const item of items) {
          const { home, away } = extractTeamNames(item);
          const { home: homeLogo, away: awayLogo } = extractTeamLogos(item);
          const { home: homeCc, away: awayCc } = extractCountryCodes(item);
          if (isPlaceholderTeamNames(home, away)) continue;
          const apiId = item.fixture?.id;
          if (!apiId) continue;
          await this.fixtureRepo.update(
            { apiId },
            { homeTeamName: home, awayTeamName: away, homeTeamLogo: homeLogo, awayTeamLogo: awayLogo, homeCountryCode: homeCc, awayCountryCode: awayCc, syncedAt: new Date() },
          );
          fixed++;
        }
      } catch (err) {
        this.logger.warn(`Backfill batch error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (fixed > 0) {
      this.logger.log(`Backfilled ${fixed} fixture(s) with real team names (was "Home vs Away")`);
    }
    await this.repairPickLabels();
    return fixed;
  }

  private async repairPickLabels(): Promise<void> {
    try {
      await repairPlaceholderPickLabels((sql, params) => this.fixtureRepo.query(sql, params));
    } catch (err) {
      this.logger.warn(`Placeholder pick label repair failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
