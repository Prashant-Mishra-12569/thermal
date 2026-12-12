import { shortAddress } from '../lib/address.js';
import type { Logger } from '../lib/logger.js';
import { CoinGeckoError, MAX_TRADE_SPAN_MS, type CoinGeckoService, type WalletTrade } from './coingecko.js';

export type Tier = 'seeker' | 'wallet' | 'explorer';

export const MIN_TRADES = 3;

/** Distinct transactions: one swap can return several rows with the same tx hash (multi-hop, split routes). */
function distinctTrades(trades: readonly WalletTrade[]): number {
  return new Set(trades.filter((t) => !t.isAnomalous).map((t) => t.txHash)).size;
}

/** 'wallet' with real trading history in the last 30 days, else 'explorer'. CoinGecko failures count as 'explorer'. */
export async function tierFromTrades(
  deps: { coingecko: Pick<CoinGeckoService, 'getWalletTrades'>; logger: Logger },
  wallet: string,
  nowMs: number,
): Promise<Exclude<Tier, 'seeker'>> {
  const enough = (trades: readonly WalletTrade[]) => distinctTrades(trades) >= MIN_TRADES;
  try {
    const trades = await deps.coingecko.getWalletTrades(wallet, {
      from: new Date(nowMs - MAX_TRADE_SPAN_MS),
      to: new Date(nowMs),
      perPage: 300,
      maxPages: 5,
      stopWhen: enough,
    });
    return enough(trades) ? 'wallet' : 'explorer';
  } catch (err) {
    deps.logger.warn('trade history check failed', {
      wallet: shortAddress(wallet),
      ...(err instanceof CoinGeckoError ? { code: err.code, status: err.status } : { code: 'UNKNOWN' }),
    });
    return 'explorer';
  }
}
