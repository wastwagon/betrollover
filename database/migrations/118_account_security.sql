-- Optional authenticator-app 2FA and one-time codes for sensitive actions (withdrawals).
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_secret VARCHAR(255) NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_enabled_at TIMESTAMP NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_backup_codes TEXT NULL;

COMMENT ON COLUMN users.two_factor_secret IS 'AES-256-GCM encrypted TOTP secret; set during setup, active only when two_factor_enabled_at is set.';
COMMENT ON COLUMN users.two_factor_backup_codes IS 'JSON array of SHA-256 hashes of unused backup codes.';

CREATE TABLE IF NOT EXISTS security_action_codes (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose VARCHAR(32) NOT NULL,
  code_hash VARCHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_security_action_codes_user_purpose ON security_action_codes (user_id, purpose);
