import type { NewNonce, IssuedNonce } from '../services/siws.js';
import type { Db } from './types.js';

export async function insertNonce(db: Db, n: NewNonce): Promise<void> {
  await db.query('INSERT INTO nonces (nonce, address, issued_at, expires_at) VALUES ($1, $2, $3, $4)', [
    n.nonce,
    n.address,
    n.issuedAt,
    n.expiresAt,
  ]);
}

/** Atomically mark a nonce used by `address`. Null when it is unknown, used, expired or issued to another address. */
export async function consumeNonce(db: Db, nonce: string, address: string, nowSec: number): Promise<IssuedNonce | null> {
  const [row] = await db.query<{ issued_at: string | number; expires_at: string | number }>(
    `UPDATE nonces SET used = TRUE
     WHERE nonce = $1 AND (address IS NULL OR address = $2) AND used = FALSE AND expires_at > $3
     RETURNING issued_at, expires_at`,
    [nonce, address, nowSec],
  );
  // BIGINT may come back as a string.
  return row ? { nonce, address, issuedAt: Number(row.issued_at), expiresAt: Number(row.expires_at) } : null;
}

export async function deleteExpiredNonces(db: Db, nowSec: number): Promise<void> {
  await db.query('DELETE FROM nonces WHERE expires_at <= $1', [nowSec]);
}
