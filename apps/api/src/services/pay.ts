import { SKR_DECIMALS, SKR_MINT, SOL_DECIMALS, toNumber, USDC_DECIMALS, USDC_MINT, WSOL_MINT } from '@thermal/shared';
import { z } from 'zod';
import { TtlCache } from '../lib/cache.js';
import type { CoinGeckoService } from './coingecko.js';

export const PAY_TOKENS = {
  SOL: { mint: WSOL_MINT, decimals: SOL_DECIMALS },
  USDC: { mint: USDC_MINT, decimals: USDC_DECIMALS },
  SKR: { mint: SKR_MINT, decimals: SKR_DECIMALS },
} as const;
export type PayToken = keyof typeof PAY_TOKENS;

const CACHE_MS = 20_000;
/** USDC counts as $1 while its market price is this close; further away, the price is not trusted. */
const USDC_DRIFT = 0.02;

/** USD. Null when missing or not believable. */
export type PayPrices = Record<PayToken, number | null>;

export interface PayPriceService {
  /** At most 20 seconds old. Throws when CoinGecko fails: an older price is never used for money. */
  get(): Promise<PayPrices>;
}

const pricesResponse = z.object({
  data: z.object({ attributes: z.object({ token_prices: z.record(z.string(), z.unknown().transform(toNumber)) }) }),
});

export function createPayPrices(deps: { coingecko: Pick<CoinGeckoService, 'cg'>; now: () => number }): PayPriceService {
  const cache = new TtlCache<PayPrices>({ now: deps.now });
  return {
    get: () =>
      cache.wrap('pay', CACHE_MS, async () => {
        const { data } = await deps.coingecko.cg({
          path: '/onchain/simple/networks/solana/token_price/{addresses}',
          params: { addresses: Object.values(PAY_TOKENS).map((t) => t.mint).join(',') },
          schema: pricesResponse,
        });
        const price = (token: PayToken) => {
          const value = data.attributes.token_prices[PAY_TOKENS[token].mint] ?? null;
          return value !== null && value > 0 ? value : null;
        };
        const usdc = price('USDC');
        return {
          SOL: price('SOL'),
          USDC: usdc !== null && Math.abs(usdc - 1) <= USDC_DRIFT ? 1 : null,
          SKR: price('SKR'),
        };
      }),
  };
}
