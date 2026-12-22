import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { NewsArticle } from './entities/news-article.entity';
import { Fixture } from '../fixtures/entities/fixture.entity';
import { ApiSettings } from '../admin/entities/api-settings.entity';
import { getSportApiBaseUrl, isSportEnabled, type SportType } from '../../config/sports.config';
import { API_CALL_DELAY_MS } from '../../config/api-limits.config';
import { NEWS_INJURIES_SYNC, resolveNewsSyncSeason } from '../../config/news-sync.config';
import {
  injuryArticleCopy,
  injuryArticleSlug,
  isLegacyInjuryContent,
  normalizeInjuryRow,
} from './news-injury-normalizer';
import { InjuryAlertsService, type NewInjuryForAlert } from './injury-alerts.service';

interface InjuriesResponse {
  response?: Record<string, unknown>[];
  errors?: Record<string, string>;
}

@Injectable()
export class InjuriesSyncService {
  private readonly logger = new Logger(InjuriesSyncService.name);

  constructor(
    @InjectRepository(NewsArticle)
    private newsRepo: Repository<NewsArticle>,
    @InjectRepository(ApiSettings)
    private apiSettingsRepo: Repository<ApiSettings>,
    @InjectRepository(Fixture)
    private fixtureRepo: Repository<Fixture>,
    private configService: ConfigService,
    private injuryAlerts: InjuryAlertsService,
  ) {}

  private async getKey(): Promise<string> {
    try {
      const settings = await this.apiSettingsRepo.findOne({
        where: { id: 1 },
        select: ['apiSportsKey'],
      });
      return settings?.apiSportsKey || process.env.API_SPORTS_KEY || '';
    } catch {
      return process.env.API_SPORTS_KEY || '';
    }
  }

  private slugify(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 90);
  }

  private async fetchInjuriesForLeague(
    sport: SportType,
    leagueId: number,
    season: number,
    headers: Record<string, string>,
  ): Promise<Record<string, unknown>[]> {
    const url = `${getSportApiBaseUrl(sport)}/injuries?league=${leagueId}&season=${season}`;
    const res = await fetch(url, { headers });
    const data = (await res.json()) as InjuriesResponse;
    if (data.errors && Object.keys(data.errors).length > 0) {
      throw new Error(`API error: ${JSON.stringify(data.errors)}`);
    }
    return data.response || [];
  }

  /** Sync real injuries from API-Sports into news_articles (per sport config). */
  async sync(): Promise<{ added: number; skipped: number; imagesBackfilled: number; articlesRefreshed: number; tipsterAlerts: number; errors: string[]; bySport: Record<string, number> }> {
    const key = await this.getKey();
    if (!key) {
      this.logger.warn('API_SPORTS_KEY not set.');
      return { added: 0, skipped: 0, imagesBackfilled: 0, articlesRefreshed: 0, tipsterAlerts: 0, errors: ['API key not configured'], bySport: {} };
    }
    const newInjuries: NewInjuryForAlert[] = [];

    const headers = { 'x-apisports-key': key };
    let added = 0;
    let skipped = 0;
    let imagesBackfilled = 0;
    let articlesRefreshed = 0;
    const errors: string[] = [];
    const bySport: Record<string, number> = {};

    for (const cfg of NEWS_INJURIES_SYNC) {
      if (!isSportEnabled(cfg.sport)) continue;
      bySport[cfg.sport] = 0;
      const season = resolveNewsSyncSeason(cfg.seasonMode);

      this.logger.log(`Syncing ${cfg.sport} injuries (${cfg.leagueIds.length} leagues, season ${season})...`);

      for (const leagueId of cfg.leagueIds) {
        try {
          const rows = await this.fetchInjuriesForLeague(cfg.sport, leagueId, season, headers);
          const injuries = rows
            .map((row) => normalizeInjuryRow(row, cfg.sport))
            .filter((i): i is NonNullable<typeof i> => i !== null);

          const absentees = new Map<string, string[]>();
          for (const i of injuries) {
            const k = `${i.fixtureApiId}:${i.teamId}`;
            const list = absentees.get(k) ?? [];
            if (!list.includes(i.playerName)) list.push(i.playerName);
            absentees.set(k, list);
          }
          const fixtures = cfg.sport === 'football' ? await this.loadFixtures(injuries.map((i) => i.fixtureApiId)) : new Map<number, Fixture>();

          for (const injury of injuries) {

            const publishedAt = injury.publishedAt;
            const dateStr = publishedAt.toISOString().split('T')[0];
            const slug = this.slugify(
              injuryArticleSlug(cfg.sport, injury.playerId, injury.teamId, dateStr),
            );

            const fixture = fixtures.get(injury.fixtureApiId);
            const isHome = fixture?.homeTeamName === injury.teamName;
            const isAway = fixture?.awayTeamName === injury.teamName;
            const { title, excerpt, content } = injuryArticleCopy(injury, dateStr, {
              opponentName: isHome ? fixture?.awayTeamName : isAway ? fixture?.homeTeamName : null,
              isHome: isHome ? true : isAway ? false : null,
              teammatesOut: absentees.get(`${injury.fixtureApiId}:${injury.teamId}`),
            });

            const existing = await this.newsRepo.findOne({ where: { slug, language: 'en' } });
            if (existing) {
              const patch: Partial<NewsArticle> = {};
              if (!existing.imageUrl && injury.imageUrl) {
                patch.imageUrl = injury.imageUrl;
                imagesBackfilled++;
              }
              if (isLegacyInjuryContent(existing.content) && existing.content !== content) {
                patch.content = content;
                articlesRefreshed++;
              }
              if (Object.keys(patch).length > 0) await this.newsRepo.update(existing.id, patch);
              skipped++;
              continue;
            }

            await this.newsRepo.save(
              this.newsRepo.create({
                slug,
                title,
                excerpt,
                content,
                category: 'injury',
                sport: cfg.sport,
                featured: false,
                metaDescription: title,
                imageUrl: injury.imageUrl,
                publishedAt,
              }),
            );
            added++;
            bySport[cfg.sport]++;
            if (fixture?.matchDate && (isHome || isAway)) {
              newInjuries.push({
                fixtureId: fixture.id,
                matchLabel: `${fixture.homeTeamName} vs ${fixture.awayTeamName}`,
                matchDate: new Date(fixture.matchDate),
                teamName: injury.teamName,
                playerName: injury.playerName,
              });
            }
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${cfg.sport} league ${leagueId}: ${msg}`);
          this.logger.warn(`Injuries sync ${cfg.sport} league ${leagueId}: ${msg}`);
        }
        await new Promise((r) => setTimeout(r, API_CALL_DELAY_MS));
      }
    }

    let tipsterAlerts = 0;
    try {
      tipsterAlerts = await this.injuryAlerts.notifyTipsters(newInjuries);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`tipster alerts: ${msg}`);
      this.logger.warn(`Injury tipster alerts failed: ${msg}`);
    }

    this.logger.log(
      `Injuries sync complete: ${added} new articles added, ${skipped} skipped, ${imagesBackfilled} images backfilled, ${articlesRefreshed} articles refreshed, ${tipsterAlerts} tipster alerts`,
    );
    return { added, skipped, imagesBackfilled, articlesRefreshed, tipsterAlerts, errors, bySport };
  }

  private async loadFixtures(apiIds: number[]): Promise<Map<number, Fixture>> {
    const ids = [...new Set(apiIds.filter((id) => id > 0))];
    if (ids.length === 0) return new Map();
    const rows = await this.fixtureRepo.find({
      where: { apiId: In(ids) },
      select: ['id', 'apiId', 'homeTeamName', 'awayTeamName', 'matchDate'],
    });
    return new Map(rows.map((f) => [f.apiId, f]));
  }

  @Cron('5 1 * * *')
  async handleDailySync(): Promise<void> {
    if (this.configService.get('ENABLE_SCHEDULING') !== 'true') return;
    const result = await this.sync();
    if (result.added > 0) {
      this.logger.log(`Daily injuries sync: ${result.added} new articles`);
    }
  }
}
