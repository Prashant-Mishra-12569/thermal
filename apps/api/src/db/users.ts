import type { Tier } from '../services/tier.js';
import { MAP_PASS } from './map.js';
import { removeFromSample } from './pulse.js';
import type { Db } from './types.js';

export interface UserRow {
  [column: string]: unknown;
  wallet: string;
  tier: Tier;
  skr_holder: boolean;
  ghost: boolean;
  area_res: number;
}

export interface SignInRecord {
  wallet: string;
  tier: Tier;
  /** undefined = could not be checked, so any existing binding is kept. */
  sgtMint: string | null | undefined;
  skr: boolean;
  nowSec: number;
}

/**
 * Create the user or refresh tier fields; ghost and other settings survive a re-login.
 * A user is never part of the anonymous sample as well, so their own controls cover everything we store.
 */
export async function upsertUser(db: Db, u: SignInRecord): Promise<void> {
  await db.transaction(async (tx) => {
    await saveUser(tx, u);
    await removeFromSample(tx, u.wallet);
  });
}

async function saveUser(tx: Db, u: SignInRecord): Promise<void> {
  await tx.query(
    `INSERT INTO users (wallet, tier, sgt_mint, skr_holder, last_active, created_at)
     VALUES ($1, $2, $3, $4, $5, $5)
     ON CONFLICT (wallet) DO UPDATE SET
       tier = EXCLUDED.tier,
       sgt_mint = CASE WHEN $6::boolean THEN EXCLUDED.sgt_mint ELSE users.sgt_mint END,
       skr_holder = EXCLUDED.skr_holder,
       last_active = EXCLUDED.last_active`,
    [u.wallet, u.tier, u.sgtMint ?? null, u.skr, u.nowSec, u.sgtMint !== undefined],
  );
}

/** Unique violation. In `upsertUser` that can only be an SGT mint bound to another wallet. */
export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';
}

export async function getUser(db: Db, wallet: string): Promise<UserRow | undefined> {
  const [row] = await db.query<UserRow>(
    // Ghost mode asked for while counted is still ghost mode to the user: it only starts counting later.
    'SELECT wallet, tier, skr_holder, (ghost OR ghost_at IS NOT NULL) AS ghost, area_res FROM users WHERE wallet = $1',
    [wallet],
  );
  return row;
}

export interface UserPatch {
  ghost?: boolean | undefined;
  areaRes?: 6 | 7 | undefined;
}

/**
 * Apply settings. Turning ghost on removes the user's presence at once, unless they opened the map in the
 * last 24 hours: then they keep counting until those 24 hours are over, and the map stays closed to them for
 * 24 hours. Turning sharing off right after looking gains nothing.
 */
export async function updateUser(db: Db, wallet: string, patch: UserPatch, nowSec: number): Promise<UserRow | undefined> {
  return db.transaction(async (tx) => {
    if (patch.areaRes !== undefined) await tx.query('UPDATE users SET area_res = $2 WHERE wallet = $1', [wallet, patch.areaRes]);
    if (patch.ghost === false) await tx.query('UPDATE users SET ghost = FALSE, ghost_at = NULL WHERE wallet = $1', [wallet]);
    if (patch.ghost === true) {
      const counted = await tx.query(
        `UPDATE users SET ghost_at = $2, share_off_at = $2
         WHERE wallet = $1 AND ghost = FALSE AND ghost_at IS NULL AND map_pass_at > $3 RETURNING wallet`,
        [wallet, nowSec, nowSec - MAP_PASS],
      );
      // Still counted where they last shared until the 24 hours are over, so their check-in stays fresh till then.
      if (counted.length) await tx.query('UPDATE presence SET updated_at = $2 WHERE wallet = $1', [wallet, nowSec]);
      if (!counted.length) {
        await tx.query('UPDATE users SET ghost = TRUE WHERE wallet = $1 AND ghost_at IS NULL', [wallet]);
        await tx.query('DELETE FROM presence p USING users u WHERE p.wallet = $1 AND u.wallet = $1 AND u.ghost = TRUE', [wallet]);
      }
    }
    return getUser(tx, wallet);
  });
}

/**
 * Remove everything stored about a wallet. Presence, trades and room memberships cascade from users.
 * Only `optOutId` stays, so the wallet is not picked for the anonymous sample later.
 */
export async function deleteUser(db: Db, wallet: string, optOutId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query('INSERT INTO pulse_opt_outs (id) VALUES ($1) ON CONFLICT DO NOTHING', [optOutId]);
    await removeFromSample(tx, wallet);
    await tx.query('DELETE FROM users WHERE wallet = $1', [wallet]);
    await tx.query('DELETE FROM holdings WHERE wallet = $1', [wallet]);
    await tx.query('DELETE FROM nonces WHERE address = $1', [wallet]);
    await tx.query('UPDATE rooms SET created_by = NULL WHERE created_by = $1', [wallet]);
  });
}
