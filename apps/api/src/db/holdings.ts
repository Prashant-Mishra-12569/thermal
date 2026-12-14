import { K_ANON } from '@thermal/shared';
import { COUNTS } from './presence.js';
import type { Db } from './types.js';

/** Below this share of what was bought, the wallet has let go of it. The rest is often dust. */
const KEEPS = 0.1;
/** Gone from the wallet, but sold less than this share: it was moved, for example to stake it. */
const SOLD = 0.5;

const ALL_SELLS = `
  SELECT wallet, token_mint, amount FROM sells WHERE block_ts > $1
  UNION ALL SELECT wallet, token_mint, amount FROM pulse_sells WHERE block_ts > $1`;

/** Every buy of the last week, by people on Thermal and by the sample. $1 is the time a week ago. */
const ALL_BUYS = `
  SELECT t.wallet, t.token_mint, t.amount, 0 AS sampled FROM trades t JOIN users u ON u.wallet = t.wallet
    WHERE t.block_ts > $1 AND u.ghost = FALSE AND ${COUNTS}
  UNION ALL
  SELECT t.wallet, t.token_mint, t.amount, 1 AS sampled FROM pulse_trades t WHERE t.block_ts > $1`;

export interface HoldingCheck {
  wallet: string;
  mints: string[];
}

/**
 * Wallets to look at, longest waiting first: only for tokens that enough wallets bought to be shown.
 * The sample waits for longer, because its trades are read less often too.
 */
export async function listHoldingChecks(
  db: Db,
  q: { since: number; dueSince: number; sampleDueSince: number; limit: number },
): Promise<HoldingCheck[]> {
  const rows = await db.query<{ wallet: string; mints: string[] }>(
    `WITH buys AS (${ALL_BUYS}),
     shown AS (SELECT token_mint FROM buys GROUP BY token_mint HAVING count(DISTINCT wallet) >= ${K_ANON}),
     pairs AS (
       SELECT b.wallet, b.token_mint, max(b.sampled) AS sampled, min(COALESCE(h.checked_at, 0)) AS checked_at
       FROM buys b JOIN shown s ON s.token_mint = b.token_mint
       LEFT JOIN holdings h ON h.wallet = b.wallet AND h.token_mint = b.token_mint
       GROUP BY b.wallet, b.token_mint)
     SELECT wallet, array_agg(token_mint) AS mints FROM pairs
     GROUP BY wallet
     HAVING min(checked_at) <= CASE WHEN max(sampled) = 1 THEN $3::bigint ELSE $2::bigint END
     ORDER BY min(checked_at), wallet LIMIT $4`,
    [q.since, q.dueSince, q.sampleDueSince, q.limit],
  );
  return rows.map(({ wallet, mints }) => ({ wallet, mints }));
}

/** A null amount means it could not be read. */
export async function saveHoldings(
  db: Db,
  wallet: string,
  amounts: ReadonlyMap<string, number | null>,
  nowSec: number,
): Promise<void> {
  const rows = [...amounts].map(([mint, amount]) => ({ mint, amount }));
  // Nothing is kept about someone who left meanwhile.
  await db.query(
    `INSERT INTO holdings (wallet, token_mint, amount, checked_at)
     SELECT $1, r.mint, r.amount, $3 FROM jsonb_to_recordset($2::text::jsonb) AS r(mint TEXT, amount DOUBLE PRECISION)
     WHERE EXISTS (SELECT 1 FROM users WHERE wallet = $1) OR EXISTS (SELECT 1 FROM pulse_wallets WHERE wallet = $1)
     ON CONFLICT (wallet, token_mint) DO UPDATE SET amount = EXCLUDED.amount, checked_at = EXCLUDED.checked_at`,
    [wallet, JSON.stringify(rows), nowSec],
  );
}

/** Per token: does this wallet still have it? Wallets that were not checked lately are missing. */
export type Holders = ReadonlyMap<string, ReadonlyMap<string, boolean>>;

/** Holds wallet ids: never put it in a response. */
export async function loadHolders(db: Db, since: number, checkedSince: number): Promise<Holders> {
  const rows = await db.query<{ wallet: string; token_mint: string; holds: boolean }>(
    `WITH sold AS (SELECT wallet, token_mint, sum(amount) AS amount FROM (${ALL_SELLS}) s GROUP BY wallet, token_mint)
     SELECT b.wallet, b.token_mint,
       h.amount > ${KEEPS} * sum(b.amount) OR COALESCE(s.amount, 0) < ${SOLD} * sum(b.amount) AS holds
     FROM (${ALL_BUYS}) b JOIN holdings h ON h.wallet = b.wallet AND h.token_mint = b.token_mint
     LEFT JOIN sold s ON s.wallet = b.wallet AND s.token_mint = b.token_mint
     WHERE h.checked_at > $2 AND h.amount IS NOT NULL
     GROUP BY b.wallet, b.token_mint, h.amount, s.amount
     HAVING bool_and(b.amount > 0)`,
    [since, checkedSince],
  );
  const holders = new Map<string, Map<string, boolean>>();
  for (const { wallet, token_mint: mint, holds } of rows) {
    const list = holders.get(mint) ?? new Map<string, boolean>();
    holders.set(mint, list.set(wallet, holds));
  }
  return holders;
}

/** What each wallet paid for a token this week, and how much it got. Holds wallet ids: never put it in a response. */
export type Paid = ReadonlyMap<string, ReadonlyMap<string, { usd: number; amount: number }>>;

export async function loadPaid(db: Db, since: number): Promise<Paid> {
  const rows = await db.query<{ wallet: string; token_mint: string; usd: number; amount: number }>(
    `SELECT wallet, token_mint, sum(volume_usd) AS usd, sum(amount) AS amount FROM (
       SELECT wallet, token_mint, volume_usd, amount, block_ts FROM trades
       UNION ALL SELECT wallet, token_mint, volume_usd, amount, block_ts FROM pulse_trades) t
     WHERE block_ts > $1 AND amount > 0 AND volume_usd > 0 GROUP BY wallet, token_mint`,
    [since],
  );
  const paid = new Map<string, Map<string, { usd: number; amount: number }>>();
  for (const { wallet, token_mint: mint, usd, amount } of rows) {
    const list = paid.get(mint) ?? new Map<string, { usd: number; amount: number }>();
    paid.set(mint, list.set(wallet, { usd: Number(usd), amount: Number(amount) }));
  }
  return paid;
}
