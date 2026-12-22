import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, tap } from 'rxjs';
import { AuditService } from './audit.service';

export const AUDIT_META = 'admin_audit';

export interface AuditMeta {
  action: string;
  targetType: string;
  /** Route param holding the target id (defaults to the first route param). */
  targetParam?: string;
}

const SECRET_KEY = /pass|secret|token|key|otp|pin|code|signature|credential/i;
const RESULT_KEYS = ['id', 'status', 'balance', 'newBalance', 'previousBalance', 'amount', 'settled', 'ticketsSettled', 'isFrozen'];
const MAX_STRING = 500;

export function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (depth > 3) return '[depth]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitizeAuditValue(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) && v != null && v !== '' ? '[redacted]' : sanitizeAuditValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

function summarizeResult(result: unknown): Record<string, unknown> | undefined {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return undefined;
  const r = result as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  for (const k of RESULT_KEYS) {
    const v = r[k];
    if (v == null || typeof v === 'object') continue;
    summary[k] = v;
  }
  return Object.keys(summary).length ? summary : undefined;
}

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditService: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const meta = this.reflector.get<AuditMeta | undefined>(AUDIT_META, context.getHandler());
    if (!meta) return next.handle();
    const req = context.switchToHttp().getRequest();
    const adminId = Number(req?.user?.id);
    const params: Record<string, string> = req?.params ?? {};
    const targetId = meta.targetParam ? params[meta.targetParam] : Object.values(params)[0];

    return next.handle().pipe(
      tap((result) => {
        if (!Number.isFinite(adminId)) return;
        const details: Record<string, unknown> = {};
        if (Object.keys(params).length) details.params = params;
        if (req?.body && typeof req.body === 'object' && Object.keys(req.body).length) {
          details.body = sanitizeAuditValue(req.body);
        }
        const summary = summarizeResult(result);
        if (summary) details.result = summary;
        const ip = req?.ip || req?.headers?.['x-forwarded-for'];
        if (ip) details.ip = String(ip).split(',')[0].trim();
        void this.auditService.log(adminId, meta.action, meta.targetType, targetId ?? null, details);
      }),
    );
  }
}
