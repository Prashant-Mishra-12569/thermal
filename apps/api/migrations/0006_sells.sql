-- What people sold, from their trades. Without it, moving a token to stake it looked like letting go of it.
CREATE TABLE sells (
  tx_hash     TEXT NOT NULL,
  wallet      TEXT NOT NULL REFERENCES users(wallet) ON DELETE CASCADE,
  token_mint  TEXT NOT NULL,
  volume_usd  DOUBLE PRECISION,
  amount      DOUBLE PRECISION,
  block_ts    BIGINT NOT NULL,
  PRIMARY KEY (tx_hash, wallet, token_mint)
);
CREATE INDEX idx_sells_ts ON sells (block_ts);

CREATE TABLE pulse_sells (
  tx_hash     TEXT NOT NULL,
  wallet      TEXT NOT NULL REFERENCES pulse_wallets(wallet) ON DELETE CASCADE,
  token_mint  TEXT NOT NULL,
  volume_usd  DOUBLE PRECISION,
  amount      DOUBLE PRECISION,
  block_ts    BIGINT NOT NULL,
  PRIMARY KEY (tx_hash, wallet, token_mint)
);
CREATE INDEX idx_pulse_sells_ts ON pulse_sells (block_ts);

-- Read the last week once more, this time with the sales. The sample stays, so nothing disappears meanwhile.
UPDATE pulse_wallets SET trade_cursor = 0;
UPDATE users SET trade_cursor = NULL;
INSERT INTO pulse_budget (kind, credits, updated_at) VALUES ('read', 300, 0)
  ON CONFLICT (kind) DO UPDATE SET credits = GREATEST(pulse_budget.credits, 300);

ALTER TABLE pulse_budget DROP CONSTRAINT pulse_budget_kind_check;
ALTER TABLE pulse_budget ADD CONSTRAINT pulse_budget_kind_check
  CHECK (kind IN ('sample', 'read', 'holding', 'coins', 'ask'));
