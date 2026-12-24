-- Live community presence: who is currently viewing a chat room.
-- Complements the existing 15-minute site activity window used for online counts.

CREATE TABLE IF NOT EXISTS chat_presence (
  user_id    INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  room_slug  VARCHAR(50) NOT NULL,
  last_seen  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_presence_last_seen ON chat_presence (last_seen);
CREATE INDEX IF NOT EXISTS idx_chat_presence_room_seen ON chat_presence (room_slug, last_seen);

COMMENT ON TABLE chat_presence IS 'Heartbeat of logged-in members currently viewing a community room. Rows older than the live window are treated as left.';
