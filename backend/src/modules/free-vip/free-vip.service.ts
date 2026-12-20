import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { vipRosterUsernameSqlList } from '../../config/vip-roster.config';
import { VIP_TIPSTER_TYPE } from '../../config/vip-tipster.config';
import { isFreeVipEnabled } from '../../common/free-vip';

export type FreeVipResult = 'won' | 'lost';

export type FreeVipDeskRecord = {
  username: string;
  displayName: string;
  settled: number;
  won: number;
  lost: number;
  winRate: number;
  streak: { result: FreeVipResult; count: number } | null;
  recent: FreeVipResult[];
};

/** Prices offered in the "I'd pay for VIP" prompt (GHS / month). */
export const FREE_VIP_WAITLIST_PRICES = [20, 50, 100] as const;

const RECENT_LIMIT = 10;
const HISTORY_LIMIT = 200;

/** Current run of identical results from newest to oldest. */
export function currentStreak(results: FreeVipResult[]): { result: FreeVipResult; count: number } | null {
  if (!results.length) return null;
  const first = results[0];
  let count = 0;
  for (const r of results) {
    if (r !== first) break;
    count++;
  }
  return { result: first, count };
}

@Injectable()
export class FreeVipService {
  constructor(private readonly dataSource: DataSource) {}

  /** Public record for the Free VIP desks (VIP roster first, then Sure · Two-Fold). Voids are excluded. */
  async getTrackRecord(): Promise<{ enabled: boolean; desks: FreeVipDeskRecord[] }> {
    const desks: Array<{ user_id: number; username: string; display_name: string | null; desk_order: number }> =
      await this.dataSource.query(
        `SELECT ts.user_id, ts.username, ts.display_name,
                CASE WHEN LOWER(ts.username) IN (${vipRosterUsernameSqlList()}) THEN 0 ELSE 1 END AS desk_order
           FROM tipsters ts
          WHERE ts.user_id IS NOT NULL
            AND (LOWER(ts.username) IN (${vipRosterUsernameSqlList()}) OR ts.tipster_type = $1)
          ORDER BY desk_order ASC, ts.username ASC`,
        [VIP_TIPSTER_TYPE],
      );

    const out: FreeVipDeskRecord[] = [];
    for (const desk of desks) {
      const rows: Array<{ result: string }> = await this.dataSource.query(
        `SELECT t.result
           FROM accumulator_tickets t
          WHERE t.user_id = $1
            AND t.is_marketplace = true
            AND t.result IN ('won', 'lost')
            AND t.status NOT IN ('cancelled', 'removed', 'deleted')
          ORDER BY COALESCE(
                     (SELECT MAX(ap.match_date) FROM accumulator_picks ap WHERE ap.accumulator_id = t.id),
                     t.created_at
                   ) DESC, t.id DESC
          LIMIT ${HISTORY_LIMIT}`,
        [desk.user_id],
      );
      const totals: Array<{ won: string; lost: string }> = await this.dataSource.query(
        `SELECT COUNT(*) FILTER (WHERE t.result = 'won') AS won,
                COUNT(*) FILTER (WHERE t.result = 'lost') AS lost
           FROM accumulator_tickets t
          WHERE t.user_id = $1
            AND t.is_marketplace = true
            AND t.status NOT IN ('cancelled', 'removed', 'deleted')`,
        [desk.user_id],
      );
      const won = Number(totals[0]?.won ?? 0);
      const lost = Number(totals[0]?.lost ?? 0);
      const settled = won + lost;
      if (settled === 0) continue;
      const results = rows.map((r) => r.result as FreeVipResult);
      out.push({
        username: desk.username,
        displayName: desk.display_name || desk.username,
        settled,
        won,
        lost,
        winRate: Math.round((won / settled) * 1000) / 10,
        streak: currentStreak(results),
        recent: results.slice(0, RECENT_LIMIT),
      });
    }
    return { enabled: isFreeVipEnabled(), desks: out };
  }

  async getWaitlistStatus(userId: number): Promise<{ joined: boolean; priceGhs: number | null }> {
    const rows: Array<{ price_ghs: number | null }> = await this.dataSource.query(
      `SELECT price_ghs FROM free_vip_waitlist WHERE user_id = $1`,
      [userId],
    );
    return { joined: rows.length > 0, priceGhs: rows[0]?.price_ghs ?? null };
  }

  async joinWaitlist(
    userId: number,
    body: { priceGhs?: number | null; source?: string | null },
  ): Promise<{ joined: true; priceGhs: number | null }> {
    const price = body.priceGhs == null ? null : Number(body.priceGhs);
    if (price != null && !(FREE_VIP_WAITLIST_PRICES as readonly number[]).includes(price)) {
      throw new BadRequestException(`priceGhs must be one of ${FREE_VIP_WAITLIST_PRICES.join(', ')}`);
    }
    const source = (body.source || '').trim().slice(0, 32) || null;
    await this.dataSource.query(
      `INSERT INTO free_vip_waitlist (user_id, price_ghs, source)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE
         SET price_ghs = COALESCE(EXCLUDED.price_ghs, free_vip_waitlist.price_ghs),
             source = COALESCE(EXCLUDED.source, free_vip_waitlist.source),
             updated_at = CURRENT_TIMESTAMP`,
      [userId, price, source],
    );
    return { joined: true, priceGhs: price };
  }

  /** Admin: willingness-to-pay and engagement signals for Free VIP desks. */
  async getAdminMetrics(days = 30) {
    const windowDays = Math.min(Math.max(Math.floor(days) || 30, 1), 365);
    const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const deskFilter = `(LOWER(ts.username) IN (${vipRosterUsernameSqlList()}) OR ts.tipster_type = $2)`;

    const [waitlist] = (await this.dataSource.query(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE created_at >= $1) AS recent
         FROM free_vip_waitlist`,
      [since],
    )) as Array<{ total: string; recent: string }>;
    const priceRows = (await this.dataSource.query(
      `SELECT price_ghs, COUNT(*) AS n FROM free_vip_waitlist GROUP BY price_ghs ORDER BY price_ghs NULLS LAST`,
    )) as Array<{ price_ghs: number | null; n: string }>;

    const [published] = (await this.dataSource.query(
      `SELECT COUNT(*) AS slips, COALESCE(SUM(pm.view_count), 0) AS views
         FROM accumulator_tickets t
         JOIN tipsters ts ON ts.user_id = t.user_id
         LEFT JOIN pick_marketplace pm ON pm.accumulator_id = t.id
        WHERE t.created_at >= $1 AND t.is_marketplace = true AND ${deskFilter}`,
      [since, VIP_TIPSTER_TYPE],
    )) as Array<{ slips: string; views: string }>;

    const [copies] = (await this.dataSource.query(
      `SELECT COUNT(*) AS copies, COUNT(DISTINCT c.user_id) AS copiers
         FROM accumulator_booking_code_copies c
         JOIN accumulator_tickets t ON t.id = c.accumulator_id
         JOIN tipsters ts ON ts.user_id = t.user_id
        WHERE c.created_at >= $1 AND ${deskFilter}`,
      [since, VIP_TIPSTER_TYPE],
    )) as Array<{ copies: string; copiers: string }>;

    const [returning] = (await this.dataSource.query(
      `SELECT COUNT(*) AS users FROM (
         SELECT c.user_id
           FROM accumulator_booking_code_copies c
           JOIN accumulator_tickets t ON t.id = c.accumulator_id
           JOIN tipsters ts ON ts.user_id = t.user_id
          WHERE c.created_at >= $1 AND ${deskFilter}
          GROUP BY c.user_id
         HAVING COUNT(DISTINCT DATE(c.created_at)) >= 2
       ) r`,
      [since, VIP_TIPSTER_TYPE],
    )) as Array<{ users: string }>;

    const record = await this.getTrackRecord();
    return {
      enabled: isFreeVipEnabled(),
      windowDays,
      waitlist: {
        total: Number(waitlist?.total ?? 0),
        recent: Number(waitlist?.recent ?? 0),
        byPrice: priceRows.map((r) => ({ priceGhs: r.price_ghs, count: Number(r.n) })),
      },
      slipsPublished: Number(published?.slips ?? 0),
      slipViews: Number(published?.views ?? 0),
      bookingCodeCopies: Number(copies?.copies ?? 0),
      uniqueCopiers: Number(copies?.copiers ?? 0),
      returningCopiers: Number(returning?.users ?? 0),
      record: record.desks,
    };
  }
}
