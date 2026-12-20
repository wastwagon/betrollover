import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { isFreeVipEnabled, isFreeVipEnvDefault, setFreeVipOverride } from '../../common/free-vip';
import { VipTipsterSetupService } from '../acca-generator/vip-tipster-setup.service';
import { TelegramChannelService } from '../telegram/telegram-channel.service';

export const FREE_VIP_FLAG_KEY = 'free_vip';
const REFRESH_MS = 30_000;

export type FreeVipFlagState = {
  enabled: boolean;
  source: 'admin' | 'env';
  envDefault: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
};

/**
 * Admin runtime switch for Free VIP. The row in platform_flags wins over FREE_VIP_ENABLED and is
 * re-read periodically so every API instance converges without a restart.
 */
@Injectable()
export class FreeVipFlagService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FreeVipFlagService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly dataSource: DataSource,
    private readonly vipSetup: VipTipsterSetupService,
    private readonly telegramChannel: TelegramChannelService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async refresh(): Promise<void> {
    try {
      const rows: Array<{ enabled: boolean }> = await this.dataSource.query(
        `SELECT enabled FROM platform_flags WHERE key = $1`,
        [FREE_VIP_FLAG_KEY],
      );
      setFreeVipOverride(rows.length ? !!rows[0].enabled : null);
    } catch (err) {
      // Table missing before migrations run: keep the env value.
      this.logger.debug(`platform_flags read skipped: ${(err as Error).message}`);
    }
  }

  async getState(): Promise<FreeVipFlagState> {
    let row: { enabled: boolean; updated_at: Date | null; updated_by: string | null } | undefined;
    try {
      const rows = await this.dataSource.query(
        `SELECT pf.enabled, pf.updated_at, u.username AS updated_by
           FROM platform_flags pf
           LEFT JOIN users u ON u.id = pf.updated_by
          WHERE pf.key = $1`,
        [FREE_VIP_FLAG_KEY],
      );
      row = rows[0];
    } catch {
      row = undefined;
    }
    return {
      enabled: isFreeVipEnabled(),
      source: row ? 'admin' : 'env',
      envDefault: isFreeVipEnvDefault(),
      updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
      updatedBy: row?.updated_by ?? null,
    };
  }

  /** Flip Free VIP, then re-run the VIP setup (package on/off) and re-sync the Telegram channel About text. */
  async setEnabled(
    enabled: boolean,
    userId: number,
  ): Promise<FreeVipFlagState & { vipSetupOk: boolean; telegramSynced: boolean }> {
    await this.dataSource.query(
      `INSERT INTO platform_flags (key, enabled, updated_by, updated_at)
       VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (key) DO UPDATE
         SET enabled = EXCLUDED.enabled, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [FREE_VIP_FLAG_KEY, enabled, userId],
    );
    setFreeVipOverride(enabled);
    this.logger.log(`Free VIP switched ${enabled ? 'on' : 'off'} by user ${userId}`);

    let vipSetupOk = false;
    try {
      await this.vipSetup.initializeVipTipster();
      vipSetupOk = true;
    } catch (err) {
      this.logger.warn(`VIP setup after Free VIP switch failed: ${(err as Error).message}`);
    }

    let telegramSynced = false;
    try {
      telegramSynced = (await this.telegramChannel.syncChannelSeoDescription()).ok;
    } catch (err) {
      this.logger.warn(`Telegram description sync failed: ${(err as Error).message}`);
    }

    return { ...(await this.getState()), vipSetupOk, telegramSynced };
  }
}
