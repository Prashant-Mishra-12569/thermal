import { isExcludedMint, isParked, toNumber, WSOL_MINT } from '@thermal/shared';
import { z } from 'zod';
import { takeCredit } from '../db/pulse.js';
import type { Db } from '../db/types.js';
import { TtlCache } from '../lib/cache.js';
import { ApiError } from '../lib/errors.js';
import type { CoinGeckoService } from './coingecko.js';
import type { CrowdStats, HeatService } from './heat.js';
import type { MarketService, TokenDetails } from './market.js';

/** What someone owns, kept in memory for a moment and never stored. */
const CACHE_MS = 5 * 60_000;
const MIN_VALUE_USD = 1;
const MAX_COINS = 12;
/** Two calls a look. Protects the plan, however many people there are. */
const BUDGET = { max: 2000, perDay: 4000 };

export interface OwnCoin extends TokenDetails {
  mint: string;
  amount: number;
  valueUsd: number;
  /** What they paid on average, in USD. Null when CoinGecko saw no buy. */
  paid: number | null;
  crowd: CrowdStats | null;
}

export interface CoinsService {
  /** The wallet's coins worth $1 or more, the most valuable first. Without dollars and SOL. */
  list(wallet: string): Promise<OwnCoin[]>;
}

export interface CoinsDeps {
  db: Db;
  coingecko: Pick<CoinGeckoService, 'cg'>;
  market: Pick<MarketService, 'getTokens'>;
  heat: Pick<HeatService, 'crowd'>;
  /** Epoch ms. */
  now: () => number;
}

const numeric = z.unknown().transform(toNumber);
const balancesResponse = z.object({
  data: z.object({
    attributes: z.object({ balances: z.array(z.object({ address: z.string(), balance: numeric, value_usd: numeric })) }),
  }),
});
const pnlResponse = z.object({
  data: z.object({
    attributes: z.object({ token_stats: z.array(z.object({ address: z.string(), average_buy_price_usd: numeric })).nullish() }),
  }),
});

type Owned = { mint: string; amount: number; valueUsd: number; paid: number | null };

export function createCoins({ db, coingecko, market, heat, now }: CoinsDeps): CoinsService {
  const owned = new TtlCache<Owned[]>({ now });
  const request = { params: {} as Record<string, string>, query: { networks: 'solana', per_page: 100 } };

  async function load(wallet: string): Promise<Owned[]> {
    if (!(await takeCredit(db, 'coins', BUDGET, Math.floor(now() / 1000)))) {
      throw new ApiError(503, 'BUSY', 'Too many people are looking right now. Please try again later.');
    }
    const params = { address: wallet };
    const [{ data }, pnl] = await Promise.all([
      coingecko.cg({ ...request, path: '/onchain/wallets/{address}/balances', params, schema: balancesResponse }),
      // Nice to have. The rest works without it.
      coingecko.cg({ ...request, path: '/onchain/wallets/{address}/pnl', params, schema: pnlResponse }).catch(() => null),
    ]).catch(() => {
      throw new ApiError(502, 'UPSTREAM_ERROR', 'We could not read your coins right now.');
    });
    const paid = new Map(pnl?.data.attributes.token_stats?.map((t) => [t.address, t.average_buy_price_usd]));
    return data.attributes.balances
      .flatMap((b) => {
        if (isExcludedMint(b.address) || b.balance === null || b.value_usd === null || b.value_usd < MIN_VALUE_USD) return [];
        const average = paid.get(b.address) ?? null;
        return [{ mint: b.address, amount: b.balance, valueUsd: b.value_usd, paid: average !== null && average > 0 ? average : null }];
      })
      .sort((a, b) => b.valueUsd - a.valueUsd)
      .slice(0, MAX_COINS + 8);
  }

  return {
    async list(wallet) {
      const coins = await owned.wrap(wallet, CACHE_MS, () => load(wallet));
      if (!coins.length) return [];
      const details = await market.getTokens([WSOL_MINT, ...coins.map((c) => c.mint)]);
      const solPrice = details.get(WSOL_MINT)?.price ?? null;
      const empty: TokenDetails = { symbol: null, name: null, image: null, price: null, change24h: null };
      const rows = await Promise.all(
        coins.map(async (c) => ({ ...c, ...(details.get(c.mint) ?? empty), crowd: await heat.crowd(c.mint) })),
      );
      // A coin without a name cannot be recognised, and airdropped spam often has none.
      return rows.filter((c) => c.symbol !== null && !isParked(c, solPrice)).slice(0, MAX_COINS);
    },
  };
}
