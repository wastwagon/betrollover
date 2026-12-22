import { SetMetadata, UseInterceptors, applyDecorators } from '@nestjs/common';
import { AUDIT_META, AuditInterceptor, type AuditMeta } from './audit.interceptor';

/** Record a successful admin call in `admin_audit_log` (who, what, target, sanitized body). */
export function Audited(action: string, targetType: string, targetParam?: string) {
  return applyDecorators(
    SetMetadata(AUDIT_META, { action, targetType, targetParam } satisfies AuditMeta),
    UseInterceptors(AuditInterceptor),
  );
}
