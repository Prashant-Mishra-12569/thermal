-- "Still holding": compares what a wallet bought with what it has now.

ALTER TABLE pulse_trades ADD COLUMN amount DOUBLE PRECISION;

-- Trades read before this have no amount, so the sample starts again.
DELETE FROM pulse_wallets;
DELETE FROM pulse_budget;

ALTER TABLE pulse_budget DROP CONSTRAINT pulse_budget_kind_check;
ALTER TABLE pulse_budget ADD CONSTRAINT pulse_budget_kind_check CHECK (kind IN ('sample', 'read', 'holding'));
