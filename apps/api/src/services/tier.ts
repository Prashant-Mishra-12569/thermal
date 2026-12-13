import { isoToUnix, MIN_QUALIFYING_USD, toNumber, type Tier, type WalletTrade } from '@thermal/shared';
import { shortAddress } from '../lib/address.js';
import type { Logger } from '../lib/logger.js';
import { CoinGeckoError, MAX_TRADE_SPAN_MS, type CoinGeckoService } from './coingecko.js';

export type { Tier };

export const MIN_TRADES = 3;

/** The first and the last one at least this far apart. A wallet made for a trick this afternoon cannot show that. */
const MIN_SPAN_SEC = 7 * 86_400;

/**
 * Real trading history: at least 3 trades worth $5 or more, spread over a week or longer. One swap can return
 * several rows, so transactions are counted, at the value of their largest row.
 */
export function hasTradeHistory(trades: readonly WalletTrade[]): boolean {
  const seen = new Map<string, number>();
  for (const t of trades) {
    const at = isoToUnix(t.block_timestamp);
    if (t.is_anomalous === true || !t.tx_hash || at === null) continue;
    if ((toNumber(t.volume_in_usd) ?? 0) >= MIN_QUALIFYING_USD) seen.set(t.tx_hash, at);
  }
  const times = [...seen.values()];
  return times.length >= MIN_TRADES && Math.max(...times) - Math.min(...times) >= MIN_SPAN_SEC;
}

/** 'wallet' with real trading history in the last 30 days, else 'explorer'. CoinGecko failures count as 'explorer'. */
export async function tierFromTrades(
  deps: { coingecko: Pick<CoinGeckoService, 'getWalletTrades'>; logger: Logger },
  wallet: string,
  nowMs: number,
): Promise<Exclude<Tier, 'seeker'>> {
  try {
    const trades = await deps.coingecko.getWalletTrades(wallet, {
      from: new Date(nowMs - MAX_TRADE_SPAN_MS),
      to: new Date(nowMs),
      perPage: 300,
      maxPages: 5,
      stopWhen: hasTradeHistory,
    });
    return hasTradeHistory(trades) ? 'wallet' : 'explorer';
  } catch (err) {
    deps.logger.warn('trade history check failed', {
      wallet: shortAddress(wallet),
      ...(err instanceof CoinGeckoError ? { code: err.code, status: err.status } : { code: 'UNKNOWN' }),
    });
    return 'explorer';
  }
}
