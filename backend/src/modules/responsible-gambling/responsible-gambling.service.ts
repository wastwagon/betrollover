import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ResponsibleGamblingSettings } from './entities/responsible-gambling-settings.entity';

/** Wallet transaction types that count as spending on picks. */
export const SPEND_TRANSACTION_TYPES = ['purchase', 'subscription'] as const;

const COOLING_OFF_MS = 24 * 60 * 60 * 1000;
const MAX_LIMIT = 1_000_000;

export const LIMIT_PERIODS = {
  daily: { days: 1, field: 'dailyLimit', pending: 'pendingDailyLimit' },
  weekly: { days: 7, field: 'weeklyLimit', pending: 'pendingWeeklyLimit' },
  monthly: { days: 30, field: 'monthlyLimit', pending: 'pendingMonthlyLimit' },
} as const;

export type LimitPeriod = keyof typeof LIMIT_PERIODS;
export type LimitSet = Record<LimitPeriod, number | null>;

export const SELF_EXCLUSION_DAYS = [1, 7, 30, 180] as const;

const PERIODS = Object.keys(LIMIT_PERIODS) as LimitPeriod[];

/** A new limit is "stricter" (applies now) if it sets a cap where there was none, or lowers one. */
export function isStricter(current: number | null, next: number | null): boolean {
  if (next == null) return current == null;
  return current == null || next <= current;
}

/** Split a requested change into what applies immediately and what waits for the cooling-off period. */
export function planLimitChange(current: LimitSet, desired: LimitSet): { immediate: LimitSet; pending: LimitSet | null } {
  const immediate = { ...current };
  let needsPending = false;
  for (const p of PERIODS) {
    if (isStricter(current[p], desired[p])) immediate[p] = desired[p];
    else needsPending = true;
  }
  return { immediate, pending: needsPending ? desired : null };
}

@Injectable()
export class ResponsibleGamblingService {
  constructor(
    @InjectRepository(ResponsibleGamblingSettings)
    private readonly repo: Repository<ResponsibleGamblingSettings>,
  ) {}

  private activeLimits(s: ResponsibleGamblingSettings | null): LimitSet {
    return { daily: s?.dailyLimit ?? null, weekly: s?.weeklyLimit ?? null, monthly: s?.monthlyLimit ?? null };
  }

  /** Load settings, promoting a pending (looser) change once its cooling-off period has passed. */
  private async load(userId: number, manager?: EntityManager): Promise<ResponsibleGamblingSettings | null> {
    const repo = manager ? manager.getRepository(ResponsibleGamblingSettings) : this.repo;
    const s = await repo.findOne({ where: { userId } });
    if (s?.pendingEffectiveAt && s.pendingEffectiveAt.getTime() <= Date.now()) {
      s.dailyLimit = s.pendingDailyLimit;
      s.weeklyLimit = s.pendingWeeklyLimit;
      s.monthlyLimit = s.pendingMonthlyLimit;
      s.pendingDailyLimit = s.pendingWeeklyLimit = s.pendingMonthlyLimit = null;
      s.pendingEffectiveAt = null;
      await repo.save(s);
    }
    return s;
  }

  private async spentSince(userId: number, days: number, manager?: EntityManager): Promise<number> {
    const runner = manager ?? this.repo.manager;
    const rows: { spent: string | null }[] = await runner.query(
      `SELECT COALESCE(SUM(-amount), 0) AS spent
         FROM wallet_transactions
        WHERE user_id = $1 AND type = ANY($2) AND status = 'completed' AND amount < 0
          AND created_at > NOW() - ($3 || ' days')::interval`,
      [userId, SPEND_TRANSACTION_TYPES, String(days)],
    );
    return Number(rows[0]?.spent ?? 0);
  }

  async getForUser(userId: number) {
    const s = await this.load(userId);
    const spent = {} as Record<LimitPeriod, number>;
    for (const p of PERIODS) spent[p] = await this.spentSince(userId, LIMIT_PERIODS[p].days);
    const excludedUntil = s?.selfExcludedUntil && s.selfExcludedUntil.getTime() > Date.now() ? s.selfExcludedUntil : null;
    return {
      limits: this.activeLimits(s),
      pending: s?.pendingEffectiveAt
        ? { limits: { daily: s.pendingDailyLimit, weekly: s.pendingWeeklyLimit, monthly: s.pendingMonthlyLimit }, effectiveAt: s.pendingEffectiveAt }
        : null,
      spent,
      selfExcludedUntil: excludedUntil,
      selfExclusionOptions: SELF_EXCLUSION_DAYS,
    };
  }

  async updateLimits(userId: number, input: Partial<Record<LimitPeriod, number | null>>) {
    const desired = {} as LimitSet;
    const s = (await this.load(userId)) ?? this.repo.create({ userId });
    const current = this.activeLimits(s);
    for (const p of PERIODS) {
      const raw = p in input ? input[p] : current[p];
      if (raw == null) {
        desired[p] = null;
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0 || n > MAX_LIMIT) {
        throw new BadRequestException(`The ${p} limit must be a positive amount (or empty for no limit).`);
      }
      desired[p] = Math.round(n * 100) / 100;
    }
    if (desired.daily != null && desired.weekly != null && desired.daily > desired.weekly) {
      throw new BadRequestException('Your daily limit cannot be higher than your weekly limit.');
    }
    if (desired.weekly != null && desired.monthly != null && desired.weekly > desired.monthly) {
      throw new BadRequestException('Your weekly limit cannot be higher than your monthly limit.');
    }

    const { immediate, pending } = planLimitChange(current, desired);
    s.dailyLimit = immediate.daily;
    s.weeklyLimit = immediate.weekly;
    s.monthlyLimit = immediate.monthly;
    s.pendingDailyLimit = pending?.daily ?? null;
    s.pendingWeeklyLimit = pending?.weekly ?? null;
    s.pendingMonthlyLimit = pending?.monthly ?? null;
    s.pendingEffectiveAt = pending ? new Date(Date.now() + COOLING_OFF_MS) : null;
    await this.repo.save(s);
    return this.getForUser(userId);
  }

  async selfExclude(userId: number, days: number) {
    if (!SELF_EXCLUSION_DAYS.includes(days as (typeof SELF_EXCLUSION_DAYS)[number])) {
      throw new BadRequestException(`Choose a break of ${SELF_EXCLUSION_DAYS.join(', ')} days.`);
    }
    const s = (await this.load(userId)) ?? this.repo.create({ userId });
    const until = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    if (!s.selfExcludedUntil || s.selfExcludedUntil < until) s.selfExcludedUntil = until;
    await this.repo.save(s);
    return this.getForUser(userId);
  }

  /** Throws if the user is on a break or the spend would exceed one of their limits. */
  async assertCanSpend(userId: number, amount: number, manager?: EntityManager): Promise<void> {
    const s = await this.load(userId, manager);
    if (!s) return;
    if (s.selfExcludedUntil && s.selfExcludedUntil.getTime() > Date.now()) {
      throw new ForbiddenException(
        `You're taking a break until ${s.selfExcludedUntil.toUTCString()}. Purchases and subscriptions are paused until then.`,
      );
    }
    const limits = this.activeLimits(s);
    for (const p of PERIODS) {
      const limit = limits[p];
      if (limit == null) continue;
      const spent = await this.spentSince(userId, LIMIT_PERIODS[p].days, manager);
      if (spent + amount > limit + 1e-9) {
        const left = Math.max(0, limit - spent);
        throw new ForbiddenException(
          `This would go over your ${p} spending limit of GHS ${limit.toFixed(2)} (GHS ${left.toFixed(2)} left). You can change limits in Profile → Spending limits.`,
        );
      }
    }
  }
}
