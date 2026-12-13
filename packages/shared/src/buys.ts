import { MIN_QUALIFYING_USD } from './limits';
import { isExcludedMint } from './mints';
import { compareText, isoToUnix, toNumber } from './parse';
import type { WalletTrade } from './schemas';

/** Net below this share of the gross received is a pass-through leftover. */
const DUST_SHARE = 0.01;

export interface NetBuy {
  txHash: string;
  mint: string;
  /** Net tokens received, in whole tokens (not base units). */
  amount: number;
  volumeUsd: number;
  /** Pool of the largest row that delivered the token. */
  pool: string | null;
  /** Unix seconds. */
  blockTs: number;
}

/** The other side: what one wallet gave away for something else. */
export interface NetSell {
  txHash: string;
  mint: string;
  /** Net tokens given, in whole tokens. */
  amount: number;
  volumeUsd: number;
  /** Unix seconds. */
  blockTs: number;
}

interface Row {
  txHash: string;
  from: string;
  to: string;
  given: number;
  received: number;
  priceTo: number;
  usd: number;
  pool: string | null;
  ts: number;
}

interface TokenFlow {
  received: number;
  receivedUsd: number;
  given: number;
  givenUsd: number;
  pool: string | null;
  poolUsd: number;
}

function parseRow(t: WalletTrade): Row | null {
  if (t.is_anomalous === true) return null;
  const given = toNumber(t.from_token_amount);
  const received = toNumber(t.to_token_amount);
  const priceTo = toNumber(t.price_to_in_usd);
  const ts = isoToUnix(t.block_timestamp);
  if (!t.tx_hash || !t.from_token_address || !t.to_token_address) return null;
  if (given === null || received === null || priceTo === null || ts === null) return null;
  if (given < 0 || received < 0 || priceTo < 0) return null;
  return {
    txHash: t.tx_hash,
    from: t.from_token_address,
    to: t.to_token_address,
    given,
    received,
    priceTo,
    usd: Math.max(0, toNumber(t.volume_in_usd) ?? received * priceTo),
    pool: t.pool_address ?? null,
    ts,
  };
}

/**
 * What one wallet really bought, per transaction.
 * The `kind` field is relative to the pool, so only the token flow is used.
 * Pass whole transactions: one swap can span several rows.
 */
export const netBuys = (trades: readonly WalletTrade[]): NetBuy[] => netFlows(trades).buys;

/** What one wallet really bought and sold. A transfer, for example to stake, is neither. */
export function netFlows(trades: readonly WalletTrade[]): { buys: NetBuy[]; sells: NetSell[] } {
  const byTx = new Map<string, Row[]>();
  for (const trade of trades) {
    const row = parseRow(trade);
    if (!row) continue;
    const rows = byTx.get(row.txHash);
    if (rows) rows.push(row);
    else byTx.set(row.txHash, [row]);
  }

  const buys: NetBuy[] = [];
  const sells: NetSell[] = [];
  for (const [txHash, rows] of byTx) {
    const flows = new Map<string, TokenFlow>();
    const flowOf = (mint: string): TokenFlow => {
      let flow = flows.get(mint);
      if (!flow) {
        flow = { received: 0, receivedUsd: 0, given: 0, givenUsd: 0, pool: null, poolUsd: -1 };
        flows.set(mint, flow);
      }
      return flow;
    };

    let blockTs = 0;
    for (const row of rows) {
      blockTs = Math.max(blockTs, row.ts);
      const out = flowOf(row.from);
      out.given += row.given;
      out.givenUsd += row.usd;
      const flow = flowOf(row.to);
      const usd = row.received * row.priceTo;
      flow.received += row.received;
      flow.receivedUsd += usd;
      const winsTie = usd === flow.poolUsd && compareText(row.pool ?? '', flow.pool ?? '') < 0;
      if (usd > flow.poolUsd || winsTie) {
        flow.pool = row.pool;
        flow.poolUsd = usd;
      }
    }

    for (const [mint, flow] of flows) {
      if (isExcludedMint(mint)) continue;
      const amount = flow.received - flow.given;
      if (-amount > flow.given * DUST_SHARE) {
        const volumeUsd = -amount * (flow.givenUsd / flow.given);
        if (volumeUsd >= MIN_QUALIFYING_USD) sells.push({ txHash, mint, amount: -amount, volumeUsd, blockTs });
        continue;
      }
      if (amount <= 0 || amount < flow.received * DUST_SHARE) continue;
      // Net amount times the volume-weighted price.
      const volumeUsd = amount * (flow.receivedUsd / flow.received);
      if (volumeUsd < MIN_QUALIFYING_USD) continue;
      buys.push({ txHash, mint, amount, volumeUsd, pool: flow.pool, blockTs });
    }
  }

  return { buys: buys.sort(oldestFirst), sells: sells.sort(oldestFirst) };
}

const oldestFirst = (a: NetSell, b: NetSell): number =>
  a.blockTs - b.blockTs || compareText(a.txHash, b.txHash) || compareText(a.mint, b.mint);

/** Distinct transactions, leaving out anomalous rows. */
export function countDistinctTrades(trades: readonly WalletTrade[]): number {
  const seen = new Set<string>();
  for (const t of trades) {
    if (t.is_anomalous !== true && t.tx_hash) seen.add(t.tx_hash);
  }
  return seen.size;
}
