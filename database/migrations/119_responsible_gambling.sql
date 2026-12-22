-- Player-set spending limits and self-exclusion. Limits are in wallet currency over rolling windows.
CREATE TABLE IF NOT EXISTS responsible_gambling_settings (
  user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  daily_limit NUMERIC(12,2) NULL,
  weekly_limit NUMERIC(12,2) NULL,
  monthly_limit NUMERIC(12,2) NULL,
  pending_daily_limit NUMERIC(12,2) NULL,
  pending_weekly_limit NUMERIC(12,2) NULL,
  pending_monthly_limit NUMERIC(12,2) NULL,
  pending_effective_at TIMESTAMP NULL,
  self_excluded_until TIMESTAMP NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON COLUMN responsible_gambling_settings.pending_effective_at IS 'Raised or removed limits wait 24h (cooling-off) before replacing the active ones; NULL pending value means "no limit".';
COMMENT ON COLUMN responsible_gambling_settings.self_excluded_until IS 'Purchases and subscriptions are blocked until this time; cannot be shortened by the user.';
