import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AdminAuditLog } from './entities/admin-audit-log.entity';

/** Action-name prefixes grouped for the admin audit viewer. */
export const AUDIT_CATEGORIES: Record<string, string[]> = {
  money: ['wallet_', 'deposit_', 'withdrawal_', 'escrow_', 'subscription', 'marketplace_', 'prediction_price'],
  settlement: ['settlement_', 'fixture_manual', 'sport_event_manual', 'pick_', 'picks_', 'rollover_'],
  settings: ['settings_', 'migrations_', 'ai_package'],
  users: ['user_', 'tipster_'],
  community: ['chat_', 'comment_'],
  content: ['content_', 'news_', 'ad_campaign', 'marketing_', 'support_'],
};

export interface AuditFilters {
  adminId?: number;
  action?: string;
  category?: string;
  targetType?: string;
  targetId?: string;
  beforeId?: number;
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AdminAuditLog)
    private readonly repo: Repository<AdminAuditLog>,
  ) {}

  async log(
    adminId: number,
    action: string,
    targetType: string,
    targetId?: string | number | null,
    details?: Record<string, unknown> | null,
  ): Promise<void> {
    const entry = this.repo.create({
      adminId,
      action,
      targetType,
      targetId: targetId != null ? String(targetId) : null,
      details: details ?? null,
    });
    await this.repo.save(entry).catch(() => {
      // Non-fatal: do not fail the main operation if audit write fails
    });
  }

  async getRecent(limit = 100, filters?: AuditFilters) {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (filters?.adminId) add('a.admin_id = ?', filters.adminId);
    if (filters?.action) add('a.action = ?', filters.action);
    if (filters?.targetType) add('a.target_type = ?', filters.targetType);
    if (filters?.targetId) add('a.target_id = ?', filters.targetId);
    if (filters?.beforeId) add('a.id < ?', filters.beforeId);
    const prefixes = filters?.category ? AUDIT_CATEGORIES[filters.category] : undefined;
    if (prefixes?.length) {
      const ors = prefixes.map((prefix) => {
        params.push(`${prefix}%`);
        return `a.action LIKE $${params.length}`;
      });
      where.push(`(${ors.join(' OR ')})`);
    }
    params.push(Math.min(200, Math.max(1, limit)));
    const rows = await this.repo.query(
      `SELECT a.id, a.admin_id AS "adminId", u.username AS "adminUsername", a.action,
              a.target_type AS "targetType", a.target_id AS "targetId", a.details, a.created_at AS "createdAt"
       FROM admin_audit_log a
       LEFT JOIN users u ON u.id = a.admin_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY a.id DESC
       LIMIT $${params.length}`,
      params,
    );
    return rows;
  }
}
