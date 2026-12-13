import type { BuyEvent, NetSell } from '@thermal/shared';
import type { Db } from './types.js';

/** People on Thermal, and the sample. The two are never counted together. */
type Table = 'sells' | 'pulse_sells';

/** Replaces the sales of the transactions that were read. Run it in the same transaction as the buys. */
export async function storeSells(
  tx: Db,
  table: Table,
  wallet: string,
  r: { txHashes: readonly string[]; sells: readonly NetSell[] },
): Promise<void> {
  if (r.txHashes.length) {
    await tx.query(`DELETE FROM ${table} WHERE wallet = $1 AND tx_hash IN (SELECT jsonb_array_elements_text($2::text::jsonb))`, [
      wallet,
      JSON.stringify(r.txHashes),
    ]);
  }
  if (!r.sells.length) return;
  const rows = r.sells.map((s) => ({ tx_hash: s.txHash, token_mint: s.mint, volume_usd: s.volumeUsd, amount: s.amount, block_ts: s.blockTs }));
  await tx.query(
    `INSERT INTO ${table} (tx_hash, wallet, token_mint, volume_usd, amount, block_ts)
     SELECT t.tx_hash, $1, t.token_mint, t.volume_usd, t.amount, t.block_ts
     FROM jsonb_to_recordset($2::text::jsonb) AS t(
       tx_hash TEXT, token_mint TEXT, volume_usd DOUBLE PRECISION, amount DOUBLE PRECISION, block_ts BIGINT)
     ON CONFLICT DO NOTHING`,
    [wallet, JSON.stringify(rows)],
  );
}

/** Holds wallet ids: never put it in a response. The caller leaves out everyone who is not counted. */
export async function listSells(db: Db, table: Table, since: number): Promise<BuyEvent[]> {
  const rows = await db.query<{ wallet: string; token_mint: string; block_ts: string | number }>(
    `SELECT wallet, token_mint, block_ts FROM ${table} WHERE block_ts > $1`,
    [since],
  );
  return rows.map((r) => ({ wallet: r.wallet, mint: r.token_mint, ts: Number(r.block_ts) }));
}
