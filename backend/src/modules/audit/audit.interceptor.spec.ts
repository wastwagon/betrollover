import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import { AUDIT_META, AuditInterceptor, sanitizeAuditValue } from './audit.interceptor';

function makeContext(req: Record<string, unknown>) {
  return {
    getHandler: () => () => undefined,
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

function setup(meta: unknown) {
  const reflector = { get: jest.fn((key: string) => (key === AUDIT_META ? meta : undefined)) } as unknown as Reflector;
  const auditService = { log: jest.fn().mockResolvedValue(undefined) };
  return { interceptor: new AuditInterceptor(reflector, auditService as any), auditService };
}

describe('sanitizeAuditValue', () => {
  it('redacts secret-looking keys at any depth and truncates long strings', () => {
    const out = sanitizeAuditValue({
      apiKey: 'abc',
      secretKey: 'sk_live_x',
      smtp: { password: 'p', host: 'mail' },
      note: 'x'.repeat(600),
      amount: 50,
    }) as any;
    expect(out.apiKey).toBe('[redacted]');
    expect(out.secretKey).toBe('[redacted]');
    expect(out.smtp).toEqual({ password: '[redacted]', host: 'mail' });
    expect(out.note.length).toBeLessThan(510);
    expect(out.amount).toBe(50);
  });

  it('keeps empty secret fields visible so "cleared" is distinguishable', () => {
    expect(sanitizeAuditValue({ apiKey: '' })).toEqual({ apiKey: '' });
  });
});

describe('AuditInterceptor', () => {
  it('logs admin, target and sanitized body after a successful call', async () => {
    const { interceptor, auditService } = setup({ action: 'wallet_adjusted', targetType: 'user' });
    const req = { user: { id: 9 }, params: { userId: '42' }, body: { amount: -20, reason: 'chargeback' }, ip: '1.2.3.4' };
    await lastValueFrom(interceptor.intercept(makeContext(req), { handle: () => of({ balance: 80, token: 'jwt' }) }));
    expect(auditService.log).toHaveBeenCalledWith(9, 'wallet_adjusted', 'user', '42', {
      params: { userId: '42' },
      body: { amount: -20, reason: 'chargeback' },
      result: { balance: 80 },
      ip: '1.2.3.4',
    });
  });

  it('does not log when the handler throws', async () => {
    const { interceptor, auditService } = setup({ action: 'deposit_status_change', targetType: 'deposit' });
    const req = { user: { id: 9 }, params: { id: '5' }, body: { status: 'approved' } };
    await expect(
      lastValueFrom(interceptor.intercept(makeContext(req), { handle: () => throwError(() => new Error('nope')) })),
    ).rejects.toThrow('nope');
    expect(auditService.log).not.toHaveBeenCalled();
  });

  it('passes through untouched without metadata', async () => {
    const { interceptor, auditService } = setup(undefined);
    const result = await lastValueFrom(interceptor.intercept(makeContext({}), { handle: () => of('ok') }));
    expect(result).toBe('ok');
    expect(auditService.log).not.toHaveBeenCalled();
  });
});
