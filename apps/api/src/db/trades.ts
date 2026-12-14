import type { BuyEvent, NetBuy, NetSell, Tier } from '@thermal/shared';
import { COUNTS } from './presence.js';
import { storeSells } from './sells.js';
import type { Db } from './types.js';

export interface IngestUser {
  wallet: string;
  tier: Tier;
  /** Unix seconds up to which trades were read. Null before the first run. */
  cursor: number | null;
}

type IngestRow = { wallet: string; tier: Tier; trade_cursor: string | number | null };

// BIGINT may come back as a string.
const toIngestUser = (r: IngestRow): IngestUser => ({
  wallet: r.wallet,
  tier: r.tier,
  cursor: r.trade_cursor === null ? null : Number(r.trade_cursor),
});

/** Undefined for an unknown user or a ghost. */
export async function getIngestUser(db: Db, wallet: string): Promise<IngestUser | undefined> {
  const [row] = await db.query<IngestRow>(
    'SELECT wallet, tier, trade_cursor FROM users WHERE wallet = $1 AND ghost = FALSE',
    [wallet],
  );
  return row && toIngestUser(row);
}

export interface Cadence {
  activeSince: number;
  /** Opened after this: due again once the cursor is at or before `fastDue`. */
  fastSince: number;
  fastDue: number;
  slowDue: number;
}

/** Wallets to read now, longest waiting first, so a run that stops early does not starve anyone. */
export async function listDueUsers(db: Db, c: Cadence): Promise<IngestUser[]> {
  const rows = await db.query<IngestRow>(
    `SELECT wallet, tier, trade_cursor FROM users
     WHERE ghost = FALSE AND last_active > $1
       AND (trade_cursor IS NULL OR trade_cursor <= $4
            OR (tier <> 'explorer' AND last_active > $2 AND trade_cursor <= $3))
     ORDER BY trade_cursor NULLS FIRST, wallet`,
    [c.activeSince, c.fastSince, c.fastDue, c.slowDue],
  );
  return rows.map(toIngestUser);
}

export interface IngestResult {
  /** Every transaction that was read, including those without a buy. */
  txHashes: readonly string[];
  buys: readonly NetBuy[];
  sells: readonly NetSell[];
  cursor: number;
  /** An explorer with real trading history becomes "wallet". Other tiers are never changed. */
  upgrade: boolean;
}

/**
 * Save one successful read, all or nothing. Transactions read again are replaced, because CoinGecko may
 * have had only part of a multi-hop swap the first time. False when the user left or went ghost meanwhile.
 */
export async function saveIngest(db: Db, wallet: string, r: IngestResult): Promise<boolean> {
  return db.transaction(async (tx) => {
    const found = await tx.query('SELECT 1 FROM users WHERE wallet = $1 AND ghost = FALSE FOR UPDATE', [wallet]);
    if (!found.length) return false;
    // ::text::jsonb keeps the driver from JSON-encoding the string a second time.
    if (r.txHashes.length) {
      await tx.query(
        'DELETE FROM trades WHERE wallet = $1 AND tx_hash IN (SELECT jsonb_array_elements_text($2::text::jsonb))',
        [wallet, JSON.stringify(r.txHashes)],
      );
    }
    if (r.buys.length) {
      const rows = r.buys.map((b) => ({
        tx_hash: b.txHash,
        token_mint: b.mint,
        volume_usd: b.volumeUsd,
        amount: b.amount,
        pool: b.pool,
        block_ts: b.blockTs,
      }));
      await tx.query(
        `INSERT INTO trades (tx_hash, wallet, token_mint, volume_usd, amount, pool, block_ts)
         SELECT t.tx_hash, $1, t.token_mint, t.volume_usd, t.amount, t.pool, t.block_ts
         FROM jsonb_to_recordset($2::text::jsonb) AS t(
           tx_hash TEXT, token_mint TEXT, volume_usd DOUBLE PRECISION, amount DOUBLE PRECISION, pool TEXT, block_ts BIGINT)
         ON CONFLICT DO NOTHING`,
        [wallet, JSON.stringify(rows)],
      );
    }
    await storeSells(tx, 'sells', wallet, r);
    await tx.query(
      `UPDATE users SET
         trade_cursor = GREATEST(COALESCE(trade_cursor, 0), $2),
         tier = CASE WHEN $3::boolean AND tier = 'explorer' THEN 'wallet' ELSE tier END
       WHERE wallet = $1`,
      [wallet, r.cursor, r.upgrade],
    );
    return true;
  });
}

/** Buys after `since` by wallets that are present and counted. */
export async function listBuys(db: Db, since: number, presentSince: number): Promise<BuyEvent[]> {
  const rows = await db.query<{ wallet: string; token_mint: string; block_ts: string | number }>(
    `SELECT t.wallet, t.token_mint, t.block_ts
     FROM trades t JOIN presence p ON p.wallet = t.wallet JOIN users u ON u.wallet = t.wallet
     WHERE t.block_ts > $1 AND p.updated_at > $2 AND u.ghost = FALSE AND ${COUNTS}`,
    [since, presentSince],
  );
  return rows.map((r) => ({ wallet: r.wallet, mint: r.token_mint, ts: Number(r.block_ts) }));
}
