-- Optional authenticator-app 2FA (off by default; users turn it on from their profile).
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_secret VARCHAR(255) NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_enabled_at TIMESTAMP NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_backup_codes TEXT NULL;

COMMENT ON COLUMN users.two_factor_secret IS 'AES-256-GCM encrypted TOTP secret; set during setup, active only when two_factor_enabled_at is set.';
COMMENT ON COLUMN users.two_factor_backup_codes IS 'JSON array of SHA-256 hashes of unused backup codes.';
