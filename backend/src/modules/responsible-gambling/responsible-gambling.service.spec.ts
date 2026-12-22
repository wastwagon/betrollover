import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ResponsibleGamblingService, isStricter, planLimitChange } from './responsible-gambling.service';
import { ResponsibleGamblingSettings } from './entities/responsible-gambling-settings.entity';

function makeService(spent = 0) {
  let row: ResponsibleGamblingSettings | null = null;
  const repo = {
    findOne: jest.fn(async () => (row ? { ...row } : null)),
    create: jest.fn((o: Partial<ResponsibleGamblingSettings>) => ({ ...new ResponsibleGamblingSettings(), ...o })),
    save: jest.fn(async (o: ResponsibleGamblingSettings) => {
      row = { ...o };
      return row;
    }),
    manager: { query: jest.fn(async () => [{ spent: String(spent) }]) },
  };
  const service = new ResponsibleGamblingService(repo as never);
  return { service, repo, getRow: () => row, setRow: (r: Partial<ResponsibleGamblingSettings>) => { row = { ...(row ?? new ResponsibleGamblingSettings()), ...r } as ResponsibleGamblingSettings; } };
}

describe('responsible gambling limits', () => {
  it('treats new or lower limits as stricter, higher or removed as looser', () => {
    expect(isStricter(null, 100)).toBe(true);
    expect(isStricter(100, 50)).toBe(true);
    expect(isStricter(100, 150)).toBe(false);
    expect(isStricter(100, null)).toBe(false);
    expect(isStricter(null, null)).toBe(true);
  });

  it('applies stricter changes now and queues looser ones', () => {
    const plan = planLimitChange({ daily: 100, weekly: 300, monthly: null }, { daily: 50, weekly: 500, monthly: 1000 });
    expect(plan.immediate).toEqual({ daily: 50, weekly: 300, monthly: 1000 });
    expect(plan.pending).toEqual({ daily: 50, weekly: 500, monthly: 1000 });
  });

  it('lowering a limit takes effect immediately', async () => {
    const { service, getRow } = makeService();
    const res = await service.updateLimits(1, { daily: 50 });
    expect(res.limits.daily).toBe(50);
    expect(res.pending).toBeNull();
    expect(getRow()!.pendingEffectiveAt).toBeNull();
  });

  it('raising a limit waits 24 hours, then applies', async () => {
    const { service, setRow } = makeService();
    await service.updateLimits(1, { daily: 50 });
    const res = await service.updateLimits(1, { daily: 200 });
    expect(res.limits.daily).toBe(50);
    expect(res.pending?.limits.daily).toBe(200);
    const wait = res.pending!.effectiveAt.getTime() - Date.now();
    expect(wait).toBeGreaterThan(23.9 * 3600_000);

    setRow({ pendingEffectiveAt: new Date(Date.now() - 1000) });
    const later = await service.getForUser(1);
    expect(later.limits.daily).toBe(200);
    expect(later.pending).toBeNull();
  });

  it('rejects invalid or inconsistent limits', async () => {
    const { service } = makeService();
    await expect(service.updateLimits(1, { daily: -5 })).rejects.toThrow(BadRequestException);
    await expect(service.updateLimits(1, { daily: 500, weekly: 100 })).rejects.toThrow(/daily limit cannot be higher/);
  });

  it('blocks a purchase that would exceed a limit and allows one within it', async () => {
    const { service } = makeService(40);
    await service.updateLimits(1, { daily: 50 });
    await expect(service.assertCanSpend(1, 10)).resolves.toBeUndefined();
    await expect(service.assertCanSpend(1, 10.01)).rejects.toThrow(/daily spending limit of GHS 50.00 \(GHS 10.00 left\)/);
  });

  it('blocks spending during self-exclusion, which cannot be shortened', async () => {
    const { service, getRow } = makeService();
    await service.selfExclude(1, 30);
    const until = getRow()!.selfExcludedUntil!.getTime();
    await expect(service.assertCanSpend(1, 1)).rejects.toThrow(ForbiddenException);
    await service.selfExclude(1, 1);
    expect(getRow()!.selfExcludedUntil!.getTime()).toBe(until);
    await expect(service.selfExclude(1, 3)).rejects.toThrow(BadRequestException);
  });

  it('allows spending when no settings exist', async () => {
    const { service } = makeService(1_000_000);
    await expect(service.assertCanSpend(1, 500)).resolves.toBeUndefined();
  });
});
