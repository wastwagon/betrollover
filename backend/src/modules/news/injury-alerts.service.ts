import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AccumulatorPick } from '../accumulators/entities/accumulator-pick.entity';
import { NotificationsService } from '../notifications/notifications.service';

export interface NewInjuryForAlert {
  /** Internal fixtures.id (what accumulator_picks.fixture_id references). */
  fixtureId: number;
  matchLabel: string;
  matchDate: Date;
  teamName: string;
  playerName: string;
}

export interface InjuryAlert {
  userId: number;
  fixtureId: number;
  matchLabel: string;
  players: string[];
}

const MAX_PLAYERS_IN_MESSAGE = 5;

/** One alert per tipster per fixture, listing every newly reported absentee for that match. */
export function buildInjuryAlerts(
  injuries: NewInjuryForAlert[],
  openPicks: { fixtureId: number; userId: number }[],
  now: Date = new Date(),
): InjuryAlert[] {
  const byFixture = new Map<number, { matchLabel: string; players: string[] }>();
  for (const i of injuries) {
    if (i.matchDate.getTime() <= now.getTime()) continue;
    const entry = byFixture.get(i.fixtureId) ?? { matchLabel: i.matchLabel, players: [] };
    const label = `${i.playerName} (${i.teamName})`;
    if (!entry.players.includes(label)) entry.players.push(label);
    byFixture.set(i.fixtureId, entry);
  }

  const seen = new Set<string>();
  const alerts: InjuryAlert[] = [];
  for (const p of openPicks) {
    const fixture = byFixture.get(p.fixtureId);
    if (!fixture) continue;
    const key = `${p.userId}:${p.fixtureId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    alerts.push({ userId: p.userId, fixtureId: p.fixtureId, ...fixture });
  }
  return alerts;
}

export function injuryAlertMessage(alert: InjuryAlert): string {
  const shown = alert.players.slice(0, MAX_PLAYERS_IN_MESSAGE).join(', ');
  const extra = alert.players.length - MAX_PLAYERS_IN_MESSAGE;
  const list = extra > 0 ? `${shown} and ${extra} more` : shown;
  return `New absences reported for ${alert.matchLabel}, which is in one of your open picks: ${list}.`;
}

@Injectable()
export class InjuryAlertsService {
  private readonly logger = new Logger(InjuryAlertsService.name);

  constructor(
    @InjectRepository(AccumulatorPick)
    private pickRepo: Repository<AccumulatorPick>,
    private notificationsService: NotificationsService,
  ) {}

  async notifyTipsters(injuries: NewInjuryForAlert[]): Promise<number> {
    const fixtureIds = [...new Set(injuries.map((i) => i.fixtureId))];
    if (fixtureIds.length === 0) return 0;

    const openPicks = await this.pickRepo
      .createQueryBuilder('p')
      .innerJoin('p.accumulator', 't')
      .select('p.fixtureId', 'fixtureId')
      .addSelect('t.userId', 'userId')
      .where('p.fixtureId IN (:...fixtureIds)', { fixtureIds })
      .andWhere('p.result = :pending', { pending: 'pending' })
      .andWhere('t.result = :pending', { pending: 'pending' })
      .andWhere('t.status IN (:...statuses)', { statuses: ['active', 'pending'] })
      .getRawMany<{ fixtureId: number; userId: number }>();

    const alerts = buildInjuryAlerts(
      injuries,
      openPicks.map((r) => ({ fixtureId: Number(r.fixtureId), userId: Number(r.userId) })),
    );

    let sent = 0;
    for (const alert of alerts) {
      try {
        await this.notificationsService.create({
          userId: alert.userId,
          type: 'injury_alert',
          title: `Team news: ${alert.matchLabel}`,
          message: injuryAlertMessage(alert),
          link: '/my-picks',
          icon: 'alert',
          metadata: { fixtureId: String(alert.fixtureId) },
        });
        sent++;
      } catch (err: unknown) {
        this.logger.warn(`Injury alert for user ${alert.userId} failed: ${err instanceof Error ? err.message : err}`);
      }
    }
    if (sent > 0) this.logger.log(`Sent ${sent} injury alert(s) to tipsters with open picks`);
    return sent;
  }
}
