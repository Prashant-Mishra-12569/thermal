-- Who sent each wallet its first SOL. Wallets funded by one personal wallet count as one person,
-- and a wallet first funded by an exchange counts a little. Deleted with the user.
ALTER TABLE users ADD COLUMN funder TEXT;
ALTER TABLE users ADD COLUMN funder_kind TEXT CHECK (funder_kind IN ('exchange', 'personal', 'unclear', 'unknown'));
ALTER TABLE users ADD COLUMN funding_checked_at BIGINT;
CREATE INDEX idx_users_funder ON users (funder);
