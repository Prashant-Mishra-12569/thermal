-- "What Seeker owners are buying": spending limits for the job, and wallets that must never be sampled.

-- Credits left. They refill with time, so a restart cannot spend more.
CREATE TABLE pulse_budget (
  kind        TEXT PRIMARY KEY CHECK (kind IN ('sample', 'read')),
  credits     DOUBLE PRECISION NOT NULL,
  updated_at  BIGINT NOT NULL
);

-- Wallets of people who deleted their data, as a keyed hash. The address itself is not kept.
CREATE TABLE pulse_opt_outs (
  id  TEXT PRIMARY KEY
);
