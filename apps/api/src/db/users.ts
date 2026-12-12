import type { Tier } from '../services/tier.js';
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
    'SELECT wallet, tier, skr_holder, ghost, area_res FROM users WHERE wallet = $1',
    [wallet],
  );
  return row;
}

export interface UserPatch {
  ghost?: boolean | undefined;
  areaRes?: 6 | 7 | undefined;
  pushToken?: string | null | undefined;
  notifSpikes?: boolean | undefined;
  notifRooms?: boolean | undefined;
}

const PATCH_COLUMNS: Record<keyof UserPatch, string> = {
  ghost: 'ghost',
  areaRes: 'area_res',
  pushToken: 'push_token',
  notifSpikes: 'notif_spikes',
  notifRooms: 'notif_rooms',
};

/** Apply settings. Turning ghost on also removes the user's presence at once. */
export async function updateUser(db: Db, wallet: string, patch: UserPatch): Promise<UserRow | undefined> {
  const keys = (Object.keys(PATCH_COLUMNS) as (keyof UserPatch)[]).filter((k) => patch[k] !== undefined);
  return db.transaction(async (tx) => {
    if (keys.length) {
      const sets = keys.map((k, i) => `${PATCH_COLUMNS[k]} = $${i + 2}`).join(', ');
      await tx.query(`UPDATE users SET ${sets} WHERE wallet = $1`, [wallet, ...keys.map((k) => patch[k])]);
    }
    if (patch.ghost) await tx.query('DELETE FROM presence WHERE wallet = $1', [wallet]);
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
