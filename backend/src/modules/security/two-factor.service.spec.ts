import { ForbiddenException } from '@nestjs/common';
import { TwoFactorService } from './two-factor.service';
import { totpCode } from '../../common/totp.util';

function makeService() {
  const users = new Map<number, Record<string, unknown>>([[1, { id: 1, email: 'u@example.com', twoFactorEnabledAt: null, twoFactorSecret: null, twoFactorBackupCodes: null }]]);
  const userRepo = {
    findOne: jest.fn(async ({ where }: { where: { id: number } }) => ({ ...users.get(where.id) })),
    update: jest.fn(async (id: number, patch: Record<string, unknown>) => {
      users.set(id, { ...users.get(id), ...patch });
    }),
  };
  const service = new TwoFactorService(userRepo as never);
  return { service, users };
}

describe('TwoFactorService', () => {
  it('is off by default', async () => {
    const { service } = makeService();
    expect(await service.isEnabled(1)).toBe(false);
  });

  it('stores the secret encrypted and enables only with a valid code', async () => {
    const { service, users } = makeService();
    const { secret, otpauthUrl } = await service.setup(1);
    expect(otpauthUrl).toContain(`secret=${secret}`);
    expect(String(users.get(1)!.twoFactorSecret)).not.toContain(secret);

    await expect(service.enable(1, '000000')).rejects.toThrow();
    const { backupCodes } = await service.enable(1, totpCode(secret));
    expect(backupCodes).toHaveLength(8);
    expect(await service.isEnabled(1)).toBe(true);
  });

  it('accepts each backup code once', async () => {
    const { service } = makeService();
    const { secret } = await service.setup(1);
    const { backupCodes } = await service.enable(1, totpCode(secret));
    expect(await service.verifyUserCode(1, backupCodes[0].toUpperCase())).toBe(true);
    expect(await service.verifyUserCode(1, backupCodes[0])).toBe(false);
    expect((await service.status(1)).backupCodesRemaining).toBe(7);
  });

  it('lets withdrawals through without a code when 2FA is off', async () => {
    const { service } = makeService();
    await expect(service.confirmWithdrawal(1, undefined)).resolves.toBeUndefined();
  });

  it('requires a valid authenticator code for withdrawals once 2FA is on', async () => {
    const { service } = makeService();
    const { secret } = await service.setup(1);
    await service.enable(1, totpCode(secret));
    await expect(service.confirmWithdrawal(1, undefined)).rejects.toThrow(/authenticator/);
    await expect(service.confirmWithdrawal(1, '000000')).rejects.toThrow(ForbiddenException);
    await expect(service.confirmWithdrawal(1, totpCode(secret))).resolves.toBeUndefined();
  });
});
