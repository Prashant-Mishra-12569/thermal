import type { Tier } from '@thermal/shared';
import { parentCells } from '../lib/cell.js';
import type { Db } from './types.js';

/**
 * Store a check-in and mark the user active. False when the user is a ghost or does not exist.
 * One statement: updating the user row first locks it, so ghost mode cannot switch on in between.
 */
export async function checkIn(db: Db, wallet: string, cell: string, nowSec: number): Promise<boolean> {
  const { r6, r5, r4 } = parentCells(cell);
  const rows = await db.query(
    `WITH active AS (
       UPDATE users SET last_active = $6 WHERE wallet = $1 AND ghost = FALSE RETURNING wallet
     )
     INSERT INTO presence (wallet, h3_r7, h3_r6, h3_r5, h3_r4, updated_at)
     SELECT wallet, $2, $3, $4, $5, $6 FROM active
     ON CONFLICT (wallet) DO UPDATE SET
       h3_r7 = EXCLUDED.h3_r7, h3_r6 = EXCLUDED.h3_r6, h3_r5 = EXCLUDED.h3_r5, h3_r4 = EXCLUDED.h3_r4,
       updated_at = EXCLUDED.updated_at
     RETURNING wallet`,
    [wallet, cell, r6, r5, r4, nowSec],
  );
  return rows.length > 0;
}

export interface PresentRow {
  [column: string]: unknown;
  wallet: string;
  tier: Tier;
  /** Resolution 7, or 6 for users who chose the larger area. */
  cell: string;
}

/** Everyone who counts: checked in after `since`, not a ghost, not an explorer. */
export async function listPresent(db: Db, since: number): Promise<PresentRow[]> {
  return db.query<PresentRow>(
    `SELECT p.wallet, u.tier, CASE WHEN u.area_res = 6 THEN p.h3_r6 ELSE p.h3_r7 END AS cell
     FROM presence p JOIN users u ON u.wallet = p.wallet
     WHERE p.updated_at > $1 AND u.ghost = FALSE AND u.tier <> 'explorer'`,
    [since],
  );
}
