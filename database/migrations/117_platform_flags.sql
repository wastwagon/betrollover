-- Runtime feature switches set from admin. A row overrides the matching env flag; no row = env default.
CREATE TABLE IF NOT EXISTS platform_flags (
  key VARCHAR(64) PRIMARY KEY,
  enabled BOOLEAN NOT NULL,
  updated_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE platform_flags IS 'Admin runtime switches (e.g. free_vip). Overrides FREE_VIP_ENABLED without a redeploy.';
