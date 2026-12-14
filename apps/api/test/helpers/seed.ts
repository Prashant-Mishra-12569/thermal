import type { Tier } from '@thermal/shared';
import type { FunderKind } from '../../src/services/people.js';
import { checkIn } from '../../src/db/presence.js';
import { signSession } from '../../src/lib/session.js';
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
  /** Who sent the first SOL. */
  funder?: string;
  funderKind?: FunderKind;
}

/** Adds a user, and a check-in when a cell is given. Returns the wallet. */
export async function seedUser(db: Db, u: SeedUser): Promise<string> {
  const wallet = u.wallet ?? createWallet().address;
  await db.query(
    'INSERT INTO users (wallet, tier, area_res, trade_cursor, last_active, created_at) VALUES ($1, $2, $3, $4, $5, $5)',
    [wallet, u.tier ?? 'seeker', u.areaRes ?? 7, u.cursor ?? null, u.seenAt],
  );
  if (u.funder !== undefined || u.funderKind !== undefined) {
    await db.query('UPDATE users SET funder = $2, funder_kind = $3, funding_checked_at = $4 WHERE wallet = $1', [
      wallet,
      u.funder ?? null,
      u.funderKind ?? null,
      u.seenAt,
    ]);
  }
  if (u.cell) await checkIn(db, wallet, u.cell, u.seenAt);
  // Set after the check-in, so a test can have a ghost whose presence row still exists.
  if (u.ghost) await db.query('UPDATE users SET ghost = TRUE WHERE wallet = $1', [wallet]);
  return wallet;
}

let n = 0;
export async function seedBuy(db: Db, wallet: string, mint: string, ts: number, amount: number | null = null): Promise<void> {
  await db.query('INSERT INTO trades (tx_hash, wallet, token_mint, volume_usd, block_ts, amount) VALUES ($1, $2, $3, 10, $4, $5)', [
    `seed${n++}`,
    wallet,
    mint,
    ts,
    amount,
  ]);
}

/** Adds a sampled wallet. Each mint is bought `ago` seconds before `now`. */
export async function seedSampled(db: Db, now: number, mints: string[] = [], ago = 3600, wallet = createWallet().address) {
  await db.query('INSERT INTO pulse_wallets (wallet, added_at, trade_cursor) VALUES ($1, $2, $2) ON CONFLICT DO NOTHING', [wallet, now - 60]);
  for (const mint of mints) {
    await db.query('INSERT INTO pulse_trades (tx_hash, wallet, token_mint, volume_usd, block_ts) VALUES ($1, $2, $3, 10, $4)', [
      `seed${n++}`,
      wallet,
      mint,
      now - ago,
    ]);
  }
  return wallet;
}

export const clearAll = (db: Db) =>
  db.exec('DELETE FROM users; DELETE FROM nonces; DELETE FROM holdings; DELETE FROM rooms;' +
      'DELETE FROM pulse_wallets; DELETE FROM pulse_budget; DELETE FROM pulse_opt_outs;');

/** Far from every place the tests use. */
export const VIEWER_CELL = '87e6c9b2cffffff';

/**
 * Someone who shares their area and opened the map, so they may see it. An explorer far away: they never
 * change any count. Returns the wallet.
 */
export async function seedViewer(db: Db, nowSec: number): Promise<string> {
  const wallet = await seedUser(db, { tier: 'explorer', seenAt: nowSec, cell: VIEWER_CELL });
  await db.query('UPDATE users SET map_pass_at = $2 WHERE wallet = $1', [wallet, nowSec]);
  return wallet;
}

/** Headers for the viewer, freshly checked in, with the map opened just now. */
export async function viewerHeaders(db: Db, wallet: string, secret: string, nowSec: number): Promise<Record<string, string>> {
  await checkIn(db, wallet, VIEWER_CELL, nowSec);
  await db.query('UPDATE users SET map_pass_at = $2 WHERE wallet = $1', [wallet, nowSec]);
  return { authorization: `Bearer ${await signSession(secret, wallet, 'explorer', nowSec)}` };
}
