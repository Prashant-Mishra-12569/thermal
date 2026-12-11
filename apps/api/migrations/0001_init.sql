-- Thermal initial schema. Timestamps are unix seconds (BIGINT).

CREATE TABLE users (
  wallet        TEXT PRIMARY KEY,
  tier          TEXT NOT NULL CHECK (tier IN ('seeker', 'wallet', 'explorer')),
  sgt_mint      TEXT UNIQUE,
  skr_holder    BOOLEAN NOT NULL DEFAULT FALSE,
  ghost         BOOLEAN NOT NULL DEFAULT FALSE,
  area_res      INTEGER NOT NULL DEFAULT 7,
  push_token    TEXT,
  notif_spikes  BOOLEAN NOT NULL DEFAULT TRUE,
  notif_rooms   BOOLEAN NOT NULL DEFAULT TRUE,
  pushes_today  INTEGER NOT NULL DEFAULT 0,
  pushes_day    TEXT,
  trade_cursor  BIGINT,
  last_active   BIGINT NOT NULL,
  created_at    BIGINT NOT NULL
);

CREATE TABLE presence (
  wallet      TEXT PRIMARY KEY REFERENCES users(wallet) ON DELETE CASCADE,
  h3_r7       TEXT NOT NULL,
  h3_r6       TEXT NOT NULL,
  h3_r5       TEXT NOT NULL,
  h3_r4       TEXT NOT NULL,
  updated_at  BIGINT NOT NULL
);
CREATE INDEX idx_presence_r7 ON presence (h3_r7, updated_at);
CREATE INDEX idx_presence_r6 ON presence (h3_r6, updated_at);

CREATE TABLE trades (
  tx_hash     TEXT NOT NULL,
  wallet      TEXT NOT NULL REFERENCES users(wallet) ON DELETE CASCADE,
  token_mint  TEXT NOT NULL,
  volume_usd  DOUBLE PRECISION,
  amount      DOUBLE PRECISION,
  pool        TEXT,
  block_ts    BIGINT NOT NULL,
  PRIMARY KEY (tx_hash, wallet, token_mint)
);
CREATE INDEX idx_trades_wallet ON trades (wallet, block_ts);
CREATE INDEX idx_trades_token ON trades (token_mint, block_ts);

CREATE TABLE holdings (
  wallet      TEXT NOT NULL,
  token_mint  TEXT NOT NULL,
  amount      DOUBLE PRECISION,
  checked_at  BIGINT NOT NULL,
  PRIMARY KEY (wallet, token_mint)
);

CREATE TABLE nonces (
  nonce       TEXT PRIMARY KEY,
  address     TEXT NOT NULL,
  issued_at   BIGINT NOT NULL,
  expires_at  BIGINT NOT NULL,
  used        BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE rooms (
  id          TEXT PRIMARY KEY,
  code        TEXT UNIQUE NOT NULL,
  name        TEXT,
  created_by  TEXT,
  ends_at     BIGINT,
  created_at  BIGINT NOT NULL
);

CREATE TABLE room_members (
  room_id    TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  wallet     TEXT NOT NULL REFERENCES users(wallet) ON DELETE CASCADE,
  joined_at  BIGINT NOT NULL,
  PRIMARY KEY (room_id, wallet)
);

CREATE TABLE spikes_sent (
  area        TEXT NOT NULL,
  token_mint  TEXT NOT NULL,
  sent_at     BIGINT NOT NULL,
  PRIMARY KEY (area, token_mint)
);

-- Sampled public Seeker-holder wallets for the aggregate "Seeker Pulse" list. Never exposed.
CREATE TABLE pulse_wallets (
  wallet        TEXT PRIMARY KEY,
  added_at      BIGINT NOT NULL,
  trade_cursor  BIGINT
);

CREATE TABLE pulse_trades (
  tx_hash     TEXT NOT NULL,
  wallet      TEXT NOT NULL REFERENCES pulse_wallets(wallet) ON DELETE CASCADE,
  token_mint  TEXT NOT NULL,
  volume_usd  DOUBLE PRECISION,
  block_ts    BIGINT NOT NULL,
  PRIMARY KEY (tx_hash, wallet, token_mint)
);
CREATE INDEX idx_pulse_trades_token ON pulse_trades (token_mint, block_ts);
