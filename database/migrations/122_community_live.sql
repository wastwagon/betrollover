-- Community presence privacy, room read state, and private messages.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS show_online_status BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS chat_room_reads (
  room_id               INT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  user_id               INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_message_id  INT NOT NULL DEFAULT 0,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS chat_dm_threads (
  id          SERIAL PRIMARY KEY,
  user_low    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_low, user_high),
  CHECK (user_low < user_high)
);

CREATE TABLE IF NOT EXISTS chat_dm_messages (
  id          SERIAL PRIMARY KEY,
  thread_id   INT NOT NULL REFERENCES chat_dm_threads(id) ON DELETE CASCADE,
  sender_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content     TEXT NOT NULL,
  is_deleted  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_dm_messages_thread_id
  ON chat_dm_messages (thread_id, id);

CREATE TABLE IF NOT EXISTS chat_dm_reads (
  thread_id             INT NOT NULL REFERENCES chat_dm_threads(id) ON DELETE CASCADE,
  user_id               INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_message_id  INT NOT NULL DEFAULT 0,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (thread_id, user_id)
);

COMMENT ON COLUMN users.show_online_status IS 'When false, the member is omitted from the public community online list.';
