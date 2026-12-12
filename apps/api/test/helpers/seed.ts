import type { Tier } from '@thermal/shared';
import { checkIn } from '../../src/db/presence.js';
import type { Db } from '../../src/db/types.js';
import { createWallet } from './wallet.js';

export interface SeedUser {
  wallet?: string;
  tier?: Tier;
  ghost?: boolean;
  areaRes?: 6 | 7;
  cell?: string;
  /** Unix seconds. */
  seenAt: number;
  cursor?: number | null;
}

/** Adds a user, and a check-in when a cell is given. Returns the wallet. */
export async function seedUser(db: Db, u: SeedUser): Promise<string> {
  const wallet = u.wallet ?? createWallet().address;
  await db.query(
    'INSERT INTO users (wallet, tier, area_res, trade_cursor, last_active, created_at) VALUES ($1, $2, $3, $4, $5, $5)',
    [wallet, u.tier ?? 'seeker', u.areaRes ?? 7, u.cursor ?? null, u.seenAt],
  );
  if (u.cell) await checkIn(db, wallet, u.cell, u.seenAt);
  // Set after the check-in, so a test can have a ghost whose presence row still exists.
  if (u.ghost) await db.query('UPDATE users SET ghost = TRUE WHERE wallet = $1', [wallet]);
  return wallet;
}

let n = 0;
export async function seedBuy(db: Db, wallet: string, mint: string, ts: number): Promise<void> {
  await db.query('INSERT INTO trades (tx_hash, wallet, token_mint, volume_usd, block_ts) VALUES ($1, $2, $3, 10, $4)', [
    `seed${n++}`,
    wallet,
    mint,
    ts,
  ]);
}

export const clearAll = (db: Db) =>
  db.exec('DELETE FROM users; DELETE FROM nonces; DELETE FROM holdings; DELETE FROM rooms;');
