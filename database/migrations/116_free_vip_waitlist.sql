-- Free VIP trust phase: users who say they would pay for VIP later.
CREATE TABLE IF NOT EXISTS free_vip_waitlist (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  price_ghs INT NULL,
  source VARCHAR(32) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT free_vip_waitlist_price_chk CHECK (price_ghs IS NULL OR (price_ghs > 0 AND price_ghs <= 10000))
);

COMMENT ON TABLE free_vip_waitlist IS 'Free VIP: "I would pay for VIP" signal. Used to decide when to switch FREE_VIP_ENABLED off.';
