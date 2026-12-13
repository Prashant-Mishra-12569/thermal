import type { BuyEvent, NetBuy, NetSell } from '@thermal/shared';
import { storeSells } from './sells.js';
import type { Db } from './types.js';

/**
 * The sample behind "What Seeker owners are buying": public wallets that are not Thermal users.
 * Their addresses stay in these tables. Never return or log them, not even shortened.
 */

export type Budget = 'sample' | 'read' | 'holding' | 'coins' | 'ask';

export interface BudgetLimits {
  /** Most credits that can be saved up. Also the starting amount. */
  max: number;
  perDay: number;
}

/** Takes one credit, if there is one. */
export async function takeCredit(db: Db, kind: Budget, { max, perDay }: BudgetLimits, nowSec: number): Promise<boolean> {
  const rows = await db.query(
    `INSERT INTO pulse_budget AS b (kind, credits, updated_at)
     VALUES ($1, $2::double precision - 1, $4::bigint)
     ON CONFLICT (kind) DO UPDATE SET
       credits = LEAST($2::double precision, b.credits + GREATEST(0, $4::bigint - b.updated_at) * $3::double precision) - 1,
       updated_at = GREATEST($4::bigint, b.updated_at)
     WHERE LEAST($2::double precision, b.credits + GREATEST(0, $4::bigint - b.updated_at) * $3::double precision) >= 1
     RETURNING kind`,
    [kind, max, perDay / 86_400, nowSec],
  );
  return rows.length > 0;
}

/** For the further pages of a read, known only afterwards. The balance may go below zero. */
export async function chargeCredits(db: Db, kind: Budget, credits: number): Promise<void> {
  if (credits > 0) await db.query('UPDATE pulse_budget SET credits = credits - $2::double precision WHERE kind = $1', [kind, credits]);
}

export async function countSample(db: Db): Promise<number> {
  const [row] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM pulse_wallets');
  return row?.n ?? 0;
}

/** Removes Thermal users, and wallets without a counted buy since `since`. Returns how many. */
export async function pruneSample(db: Db, since: number): Promise<number> {
  const rows = await db.query(
    `DELETE FROM pulse_wallets w
     WHERE EXISTS (SELECT 1 FROM users u WHERE u.wallet = w.wallet)
        OR NOT EXISTS (SELECT 1 FROM pulse_trades t WHERE t.wallet = w.wallet AND t.block_ts > $1)
     RETURNING 1 AS gone`,
    [since],
  );
  return rows.length;
}

export interface Candidate {
  wallet: string;
  /** See lib/optout. */
  optOutId: string;
}

/** Leaves out Thermal users, wallets already in the sample, and people who deleted their data. */
export async function keepNew(db: Db, candidates: readonly Candidate[]): Promise<Candidate[]> {
  if (!candidates.length) return [];
  const rows = await db.query<{ wallet: string }>(
    `SELECT c.wallet FROM jsonb_to_recordset($1::text::jsonb) AS c(wallet TEXT, "optOutId" TEXT)
     WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.wallet = c.wallet)
       AND NOT EXISTS (SELECT 1 FROM pulse_wallets w WHERE w.wallet = c.wallet)
       AND NOT EXISTS (SELECT 1 FROM pulse_opt_outs o WHERE o.id = c."optOutId")`,
    [JSON.stringify(candidates)],
  );
  const fresh = new Set(rows.map((r) => r.wallet));
  return candidates.filter((c) => fresh.has(c.wallet));
}

export interface PulseRead {
  txHashes: readonly string[];
  buys: readonly NetBuy[];
  sells: readonly NetSell[];
  cursor: number;
}

async function store(tx: Db, wallet: string, r: PulseRead): Promise<void> {
  await storeSells(tx, 'pulse_sells', wallet, r);
  // Transactions read again are replaced: the first time, only part of a swap may have been listed.
  if (r.txHashes.length) {
    await tx.query(
      'DELETE FROM pulse_trades WHERE wallet = $1 AND tx_hash IN (SELECT jsonb_array_elements_text($2::text::jsonb))',
      [wallet, JSON.stringify(r.txHashes)],
    );
  }
  if (r.buys.length) {
    const rows = r.buys.map((b) => ({ tx_hash: b.txHash, token_mint: b.mint, volume_usd: b.volumeUsd, amount: b.amount, block_ts: b.blockTs }));
    await tx.query(
      `INSERT INTO pulse_trades (tx_hash, wallet, token_mint, volume_usd, amount, block_ts)
       SELECT t.tx_hash, $1, t.token_mint, t.volume_usd, t.amount, t.block_ts
       FROM jsonb_to_recordset($2::text::jsonb) AS t(
         tx_hash TEXT, token_mint TEXT, volume_usd DOUBLE PRECISION, amount DOUBLE PRECISION, block_ts BIGINT)
       ON CONFLICT DO NOTHING`,
      [wallet, JSON.stringify(rows)],
    );
  }
}

/** Adds a wallet with its trades. False when it became a user, opted out or was added meanwhile. */
export async function addToSample(db: Db, { wallet, optOutId }: Candidate, read: PulseRead, nowSec: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const added = await tx.query(
      `INSERT INTO pulse_wallets (wallet, added_at, trade_cursor)
       SELECT $1::text, $2::bigint, $3::bigint
       WHERE NOT EXISTS (SELECT 1 FROM users WHERE wallet = $1::text)
         AND NOT EXISTS (SELECT 1 FROM pulse_opt_outs WHERE id = $4::text)
       ON CONFLICT DO NOTHING
       RETURNING 1 AS added`,
      [wallet, nowSec, read.cursor, optOutId],
    );
    if (added.length) await store(tx, wallet, read);
    return added.length > 0;
  });
}

export async function removeFromSample(db: Db, wallet: string): Promise<void> {
  await db.query('DELETE FROM pulse_wallets WHERE wallet = $1', [wallet]);
}

/** Wallets last read at or before `dueSince`, longest waiting first. */
export async function listDueSample(db: Db, dueSince: number): Promise<{ wallet: string; cursor: number }[]> {
  const rows = await db.query<{ wallet: string; trade_cursor: string | number | null }>(
    `SELECT wallet, trade_cursor FROM pulse_wallets
     WHERE trade_cursor IS NULL OR trade_cursor <= $1 ORDER BY trade_cursor NULLS FIRST, wallet`,
    [dueSince],
  );
  return rows.map((r) => ({ wallet: r.wallet, cursor: Number(r.trade_cursor ?? 0) }));
}

/** All or nothing. Does nothing when the wallet left the sample meanwhile. */
export async function saveSampleRead(db: Db, wallet: string, read: PulseRead): Promise<void> {
  await db.transaction(async (tx) => {
    const found = await tx.query('SELECT 1 AS found FROM pulse_wallets WHERE wallet = $1 FOR UPDATE', [wallet]);
    if (!found.length) return;
    await store(tx, wallet, read);
    await tx.query('UPDATE pulse_wallets SET trade_cursor = GREATEST(COALESCE(trade_cursor, 0), $2) WHERE wallet = $1', [
      wallet,
      read.cursor,
    ]);
  });
}

export interface Sample {
  wallets: string[];
  buys: BuyEvent[];
  /** When trades were last read. Null while the sample is empty. */
  readAt: number | null;
}

/** Holds wallet ids: never put it in a response. Anyone who is a Thermal user by now is left out. */
export async function loadSample(db: Db, since: number): Promise<Sample> {
  const [wallets, buys] = await Promise.all([
    db.query<{ wallet: string; trade_cursor: string | number | null }>(
      'SELECT wallet, trade_cursor FROM pulse_wallets w WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.wallet = w.wallet)',
    ),
    db.query<{ wallet: string; token_mint: string; block_ts: string | number }>(
      'SELECT wallet, token_mint, block_ts FROM pulse_trades WHERE block_ts > $1',
      [since],
    ),
  ]);
  const known = new Set(wallets.map((w) => w.wallet));
  const readAt = wallets.reduce((max, w) => Math.max(max, Number(w.trade_cursor ?? 0)), 0);
  return {
    wallets: [...known],
    buys: buys
      .filter((b) => known.has(b.wallet))
      .map((b) => ({ wallet: b.wallet, mint: b.token_mint, ts: Number(b.block_ts) })),
    readAt: readAt || null,
  };
}
