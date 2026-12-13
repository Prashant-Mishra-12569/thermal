import { netFlows, type NetBuy, type NetSell, type WalletTrade } from '@thermal/shared';
import type { CoinGeckoService } from './coingecko.js';

/** CoinGecko's maximum. A call costs 1 credit whatever its size. */
const PER_PAGE = 300;
const MINUTE = 60;
const CLOCK_SLACK = 5;

/**
 * Re-read the last 15 minutes each time, because CoinGecko can list a trade a few minutes late. Three
 * ingest rounds is a wide margin, and it is free: a call costs 1 credit whatever its range.
 */
export const READ_OVERLAP = 15 * MINUTE;
/** Trades are kept for a week. */
export const READ_BACK = 7 * 24 * 60 * MINUTE;

/** The latest time to read up to: CoinGecko takes whole minutes and rejects the future, so clocks may differ a little. */
export const readableUntil = (nowSec: number) => Math.floor((nowSec - CLOCK_SLACK) / MINUTE) * MINUTE;

export interface ReadOptions {
  /** Unix seconds, whole minutes. */
  from: number;
  to: number;
  maxPages: number;
  /** Asked after each page when there is another one. True means: enough, do not read on. */
  enough?: (trades: readonly WalletTrade[]) => boolean;
}

export interface TradeRead {
  /** Whole transactions only. */
  trades: WalletTrade[];
  /** Every transaction that was read, including those without a buy. */
  txHashes: string[];
  /** Buys of the last week. */
  buys: NetBuy[];
  /** Sales of the last week. */
  sells: NetSell[];
  /** True when there was more. The oldest trades are missing then. */
  cut: boolean;
  rows: number;
  /** Calls made, 1 credit each. */
  pages: number;
}

export async function readTrades(
  coingecko: Pick<CoinGeckoService, 'getWalletTrades'>,
  wallet: string,
  { from, to, maxPages, enough }: ReadOptions,
): Promise<TradeRead> {
  let pages = 1;
  let cut = false;
  const read = await coingecko.getWalletTrades(wallet, {
    from: new Date(Math.min(from, to) * 1000),
    to: new Date(to * 1000),
    perPage: PER_PAGE,
    maxPages,
    stopWhen: (sofar) => {
      cut = pages >= maxPages || enough?.(sofar) === true;
      if (!cut) pages++;
      return cut;
    },
  });
  // Newest first, so a cut loses the oldest trades. The last transaction may be incomplete: leave it out.
  const lastTx = read.at(-1)?.tx_hash;
  const trades = cut ? read.filter((t) => t.tx_hash !== lastTx) : read;
  const { buys, sells } = netFlows(trades);
  const recent = (t: { blockTs: number }) => t.blockTs > to - READ_BACK;
  return {
    trades,
    txHashes: [...new Set(trades.flatMap((t) => t.tx_hash ?? []))],
    buys: buys.filter(recent),
    sells: sells.filter(recent),
    cut,
    rows: read.length,
    pages,
  };
}
