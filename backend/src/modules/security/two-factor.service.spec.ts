import { ForbiddenException } from '@nestjs/common';
import * as crypto from 'crypto';
import { TwoFactorService } from './two-factor.service';
import { totpCode } from '../../common/totp.util';

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

function makeService() {
  const users = new Map<number, Record<string, unknown>>([[1, { id: 1, email: 'u@example.com', twoFactorEnabledAt: null, twoFactorSecret: null, twoFactorBackupCodes: null }]]);
  const userRepo = {
    findOne: jest.fn(async ({ where }: { where: { id: number } }) => ({ ...users.get(where.id) })),
    update: jest.fn(async (id: number, patch: Record<string, unknown>) => {
      users.set(id, { ...users.get(id), ...patch });
    }),
  };
  let codeRow: Record<string, unknown> | null = null;
  const codeRepo = {
    findOne: jest.fn(async () => (codeRow ? { ...codeRow } : null)),
    delete: jest.fn(async () => {
      codeRow = null;
    }),
    create: jest.fn((o: Record<string, unknown>) => o),
    save: jest.fn(async (o: Record<string, unknown>) => {
      codeRow = { id: 9, attempts: 0, createdAt: new Date(), ...o };
      return codeRow;
    }),
    update: jest.fn(async (_id: number, patch: Record<string, unknown>) => {
      codeRow = { ...codeRow, ...patch };
    }),
  };
  const emailService = { sendSecurityActionCode: jest.fn().mockResolvedValue({ sent: true }) };
  const service = new TwoFactorService(userRepo as never, codeRepo as never, emailService as never);
  return { service, users, codeRepo, emailService, getCodeRow: () => codeRow };
}

describe('TwoFactorService', () => {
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

  describe('withdrawal confirmation without 2FA (emailed code)', () => {
    it('emails a code and requires it', async () => {
      const { service, emailService } = makeService();
      expect(await service.requestActionCode({ id: 1, email: 'u@example.com' }, 'withdrawal')).toEqual({ method: 'email', resent: true });
      expect(emailService.sendSecurityActionCode).toHaveBeenCalledWith('u@example.com', expect.stringMatching(/^\d{6}$/), 'withdrawal');
      await expect(service.confirmAction(1, 'withdrawal', undefined)).rejects.toThrow(/emailed you/);
    });

    it('accepts the right code once, and locks after five wrong attempts', async () => {
      const { service, codeRepo, getCodeRow } = makeService();
      await service.requestActionCode({ id: 1, email: 'u@example.com' }, 'withdrawal');
      const sent = (codeRepo.save.mock.calls[0][0] as { codeHash: string }).codeHash;
      expect(sent).toHaveLength(64);

      // Swap in a known code so the test can submit it.
      await codeRepo.update(9, { codeHash: sha256('424242') });
      await expect(service.confirmAction(1, 'withdrawal', '111111')).rejects.toThrow(ForbiddenException);
      expect(getCodeRow()!.attempts).toBe(1);
      await expect(service.confirmAction(1, 'withdrawal', '424242')).resolves.toBeUndefined();
      await expect(service.confirmAction(1, 'withdrawal', '424242')).rejects.toThrow(/expired/);

      await service.requestActionCode({ id: 1, email: 'u@example.com' }, 'withdrawal');
      await codeRepo.update(9, { codeHash: sha256('424242'), attempts: 5 });
      await expect(service.confirmAction(1, 'withdrawal', '424242')).rejects.toThrow(/Too many/);
    });

    it('does not resend within a minute', async () => {
      const { service, emailService } = makeService();
      await service.requestActionCode({ id: 1, email: 'u@example.com' }, 'withdrawal');
      expect(await service.requestActionCode({ id: 1, email: 'u@example.com' }, 'withdrawal')).toEqual({ method: 'email', resent: false });
      expect(emailService.sendSecurityActionCode).toHaveBeenCalledTimes(1);
    });
  });

  it('uses the authenticator instead of email when 2FA is on', async () => {
    const { service, emailService } = makeService();
    const { secret } = await service.setup(1);
    await service.enable(1, totpCode(secret));
    expect(await service.requestActionCode({ id: 1, email: 'u@example.com' }, 'withdrawal')).toEqual({ method: 'authenticator' });
    expect(emailService.sendSecurityActionCode).not.toHaveBeenCalled();
    await expect(service.confirmAction(1, 'withdrawal', '000000')).rejects.toThrow(ForbiddenException);
    await expect(service.confirmAction(1, 'withdrawal', totpCode(secret))).resolves.toBeUndefined();
  });
});
