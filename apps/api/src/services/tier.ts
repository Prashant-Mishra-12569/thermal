import { countDistinctTrades, type Tier, type WalletTrade } from '@thermal/shared';
import { shortAddress } from '../lib/address.js';
import type { Logger } from '../lib/logger.js';
import { CoinGeckoError, MAX_TRADE_SPAN_MS, type CoinGeckoService } from './coingecko.js';

export type { Tier };

export const MIN_TRADES = 3;

/** Real trading history. One swap can return several rows, so transactions are counted. */
export const hasTradeHistory = (trades: readonly WalletTrade[]) => countDistinctTrades(trades) >= MIN_TRADES;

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
