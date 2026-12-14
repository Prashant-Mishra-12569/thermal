import type { Tier } from '@thermal/shared';
import { parentCells } from '../lib/cell.js';
import type { FunderKind } from '../services/people.js';
import type { Db } from './types.js';

/**
 * Store a check-in and mark the user active. False when the user is a ghost, or asked to be one, or does not exist.
 * One statement: updating the user row first locks it, so ghost mode cannot switch on in between.
 */
export async function checkIn(db: Db, wallet: string, cell: string, nowSec: number): Promise<boolean> {
  const { r6, r5, r4 } = parentCells(cell);
  const rows = await db.query(
    `WITH active AS (
       UPDATE users SET last_active = $6 WHERE wallet = $1 AND ghost = FALSE AND ghost_at IS NULL RETURNING wallet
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

/** A wallet that counts: a Seeker owner, a trader, or a newcomer whose first SOL came from an exchange. */
export const COUNTS = `(u.tier <> 'explorer' OR u.funder_kind = 'exchange')`;

export interface PresentRow {
  wallet: string;
  tier: Tier;
  /** Resolution 7, or 6 for users who chose the larger area. */
  cell: string;
  /** Unix seconds. */
  updatedAt: number;
  funder: string | null;
  funderKind: FunderKind | null;
}

/** Everyone who counts: checked in after `since`, not a ghost, and passing at least one check. */
export async function listPresent(db: Db, since: number): Promise<PresentRow[]> {
  const rows = await db.query<{
    wallet: string;
    tier: Tier;
    cell: string;
    updated_at: string | number;
    funder: string | null;
    funder_kind: FunderKind | null;
  }>(
    `SELECT p.wallet, u.tier, CASE WHEN u.area_res = 6 THEN p.h3_r6 ELSE p.h3_r7 END AS cell, p.updated_at,
       u.funder, u.funder_kind
     FROM presence p JOIN users u ON u.wallet = p.wallet
     WHERE p.updated_at > $1 AND u.ghost = FALSE AND ${COUNTS}`,
    [since],
  );
  return rows.map((r) => ({
    wallet: r.wallet,
    tier: r.tier,
    cell: r.cell,
    updatedAt: Number(r.updated_at),
    funder: r.funder,
    funderKind: r.funder_kind,
  }));
}
