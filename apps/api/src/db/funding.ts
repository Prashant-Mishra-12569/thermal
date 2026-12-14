import type { FunderKind } from '../services/people.js';
import type { Db } from './types.js';

/** Who sent the first SOL. `null` funder and kind: none yet, so the wallet is looked at again later. */
export interface FundingRecord {
  funder: string | null;
  kind: FunderKind | null;
}

/**
 * Wallets to look at, never checked first: active in the last `activeSince`, and not checked yet, or still without
 * any SOL when last checked before `retryBefore`.
 */
export async function listFundingDue(db: Db, q: { activeSince: number; retryBefore: number; limit: number }): Promise<string[]> {
  const rows = await db.query<{ wallet: string }>(
    `SELECT wallet FROM users
     WHERE last_active > $1
       AND (funding_checked_at IS NULL OR (funder_kind IS NULL AND funding_checked_at < $2))
     ORDER BY funding_checked_at NULLS FIRST, wallet
     LIMIT $3`,
    [q.activeSince, q.retryBefore, q.limit],
  );
  return rows.map((r) => r.wallet);
}

export async function needsFunding(db: Db, wallet: string, retryBefore: number): Promise<boolean> {
  const rows = await db.query(
    `SELECT 1 FROM users WHERE wallet = $1
       AND (funding_checked_at IS NULL OR (funder_kind IS NULL AND funding_checked_at < $2))`,
    [wallet, retryBefore],
  );
  return rows.length > 0;
}

/** Only for users that still exist. A funder, once found, never changes. */
export async function saveFunding(db: Db, wallet: string, r: FundingRecord, nowSec: number): Promise<void> {
  await db.query(
    `UPDATE users SET funder = $2, funder_kind = $3, funding_checked_at = $4
     WHERE wallet = $1 AND funder_kind IS NULL`,
    [wallet, r.funder, r.kind, nowSec],
  );
}
