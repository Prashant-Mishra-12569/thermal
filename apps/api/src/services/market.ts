import { toNumber } from '@thermal/shared';
import { z } from 'zod';
import { isSolanaAddress } from '../lib/address.js';
import { TtlCache } from '../lib/cache.js';
import type { CoinGeckoService } from './coingecko.js';

const HOUR_MS = 3_600_000;
/** CoinGecko's maximum for the token list endpoint. */
const BATCH = 50;
const WAIT_MS = 5_000;

export interface TokenDetails {
  symbol: string | null;
  name: string | null;
  image: string | null;
  /** USD. */
  price: number | null;
  /** Percent, 12.3 means +12.3%. */
  change24h: number | null;
}

type TokenInfo = Pick<TokenDetails, 'symbol' | 'name' | 'image'>;
type TokenPrice = Pick<TokenDetails, 'price' | 'change24h'>;

export interface TrendingPool extends TokenDetails {
  pool: string;
  mint: string;
  /** For example "BONK / SOL". */
  pair: string | null;
  volume24h: number | null;
  liquidity: number | null;
}

export interface Trending {
  pools: TrendingPool[];
  /** Unix seconds. */
  updatedAt: number;
}

export interface MarketService {
  /** Details per mint. Anything CoinGecko does not return in time is null, never guessed. Never throws. */
  getTokens(mints: readonly string[]): Promise<Map<string, TokenDetails>>;
  /** Trending pools on all of Solana. Serves the last good list for up to an hour when CoinGecko fails. */
  getTrending(): Promise<Trending>;
}

// A bad field becomes null, so one odd token does not hide the others.
const text = z.string().trim().min(1).nullish().catch(null).transform((v) => v ?? null);
const image = z.string().startsWith('https://').nullish().catch(null).transform((v) => v ?? null);
const numeric = z.unknown().transform(toNumber);

const tokenFields = z.object({ address: z.string(), name: text, symbol: text, image_url: image });
const tokensResponse = z.object({ data: z.array(z.object({ attributes: tokenFields })) });

const pricesResponse = z.object({
  data: z.object({
    attributes: z.object({
      token_prices: z.record(z.string(), numeric),
      h24_price_change_percentage: z.record(z.string(), numeric).nullish(),
    }),
  }),
});

const trendingResponse = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        address: z.string(),
        name: text,
        base_token_price_usd: numeric,
        reserve_in_usd: numeric,
        price_change_percentage: z.object({ h24: numeric }).nullish(),
        volume_usd: z.object({ h24: numeric }).nullish(),
      }),
      relationships: z.object({ base_token: z.object({ data: z.object({ id: z.string() }) }) }),
    }),
  ),
  included: z.array(z.object({ id: z.string(), attributes: tokenFields })).nullish(),
});

export function createMarket(deps: { coingecko: Pick<CoinGeckoService, 'cg'>; now?: () => number; waitMs?: number }): MarketService {
  const { coingecko, now = Date.now, waitMs = WAIT_MS } = deps;
  const infos = new TtlCache<TokenInfo>({ maxEntries: 5000, now });
  const prices = new TtlCache<TokenPrice>({ maxEntries: 5000, now });
  const trending = new TtlCache<Trending>({ now });
  let lastTrending: Trending | undefined;

  async function loadInfos(mints: readonly string[]): Promise<void> {
    const { data } = await coingecko.cg({
      path: '/onchain/networks/solana/tokens/multi/{addresses}',
      params: { addresses: mints.join(',') },
      schema: tokensResponse,
    });
    const found = new Map(data.map(({ attributes: a }) => [a.address, a]));
    for (const mint of mints) {
      const a = found.get(mint);
      // Unknown tokens are asked for again sooner: they may just be very new.
      if (a) infos.set(mint, { symbol: a.symbol, name: a.name, image: a.image_url }, 24 * HOUR_MS);
      else infos.set(mint, { symbol: null, name: null, image: null }, HOUR_MS / 6);
    }
  }

  async function loadPrices(mints: readonly string[]): Promise<void> {
    const { data } = await coingecko.cg({
      path: '/onchain/simple/networks/solana/token_price/{addresses}',
      params: { addresses: mints.join(',') },
      query: { include_24hr_price_change: 'true' },
      schema: pricesResponse,
    });
    const { token_prices: price, h24_price_change_percentage: change } = data.attributes;
    for (const mint of mints) prices.set(mint, { price: price[mint] ?? null, change24h: change?.[mint] ?? null }, 60_000);
  }

  async function loadMissing(cache: TtlCache<unknown>, mints: readonly string[], load: (batch: string[]) => Promise<void>) {
    const missing = mints.filter((m) => !cache.has(m));
    const batches = Array.from({ length: Math.ceil(missing.length / BATCH) }, (_, i) => missing.slice(i * BATCH, (i + 1) * BATCH));
    // The client logs failures. The fields stay null and the next request tries again.
    await Promise.all(batches.map((batch) => load(batch).catch(() => {})));
  }

  return {
    async getTokens(requested) {
      const mints = [...new Set(requested)].filter(isSolanaAddress);
      const loading = Promise.all([
        loadMissing(infos as TtlCache<unknown>, mints, loadInfos),
        loadMissing(prices as TtlCache<unknown>, mints, loadPrices),
      ]);
      // A slow or rate limited CoinGecko must not hold up the map; a late answer still fills the cache.
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([loading, new Promise((resolve) => (timer = setTimeout(resolve, waitMs)))]);
      clearTimeout(timer);
      return new Map(
        mints.map((mint) => {
          const info = infos.get(mint) ?? { symbol: null, name: null, image: null };
          return [mint, { ...info, ...(prices.get(mint) ?? { price: null, change24h: null }) }];
        }),
      );
    },

    async getTrending() {
      try {
        lastTrending = await trending.wrap('solana', 5 * 60_000, async () => {
          const { data, included } = await coingecko.cg({
            path: '/onchain/networks/solana/trending_pools',
            query: { include: 'base_token' },
            schema: trendingResponse,
          });
          const tokens = new Map(included?.map((t) => [t.id, t.attributes]));
          const pools = data.flatMap(({ attributes: a, relationships }): TrendingPool[] => {
            const { id } = relationships.base_token.data;
            const token = tokens.get(id);
            const mint = token?.address ?? id.replace(/^solana_/, '');
            if (!isSolanaAddress(mint)) return [];
            return [
              {
                pool: a.address,
                mint,
                pair: a.name,
                symbol: token?.symbol ?? null,
                name: token?.name ?? null,
                image: token?.image_url ?? null,
                price: a.base_token_price_usd,
                change24h: a.price_change_percentage?.h24 ?? null,
                volume24h: a.volume_usd?.h24 ?? null,
                liquidity: a.reserve_in_usd,
              },
            ];
          });
          return { pools, updatedAt: Math.floor(now() / 1000) };
        });
      } catch (err) {
        if (!lastTrending || now() / 1000 - lastTrending.updatedAt > HOUR_MS / 1000) throw err;
      }
      return lastTrending;
    },
  };
}
