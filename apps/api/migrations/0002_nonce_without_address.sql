-- The wallet fills in its own address, so people can connect and sign in with one approval.
ALTER TABLE nonces ALTER COLUMN address DROP NOT NULL;
