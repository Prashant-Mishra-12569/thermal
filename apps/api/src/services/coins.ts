import { isExcludedMint, NATIVE_SOL_ADDRESS, SOL_DECIMALS, toNumber, WSOL_MINT } from '@thermal/shared';
import { z } from 'zod';
import { takeCredit } from '../db/pulse.js';
import type { Db } from '../db/types.js';
import { TtlCache } from '../lib/cache.js';
import { ApiError } from '../lib/errors.js';
import type { ChainService } from './chain.js';
import type { CoinGeckoService } from './coingecko.js';
import type { CrowdStats, HeatService } from './heat.js';
import type { MarketService, TokenDetails } from './market.js';

/** What someone owns, kept in memory for a moment and never stored. */
const CACHE_MS = 5 * 60_000;
/**
 * Kept shorter when there is nothing to show, and for a while after a buy: CoinGecko can take a moment
 * to see a coin that just arrived, and the person comes to look for it.
 */
const SHORT_CACHE_MS = 30_000;
const AFTER_BUY_MS = 15 * 60_000;
/** "Worth $1": a $1 buy can arrive a few cents under, after fees and a price move. */
const MIN_VALUE_USD = 0.9;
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
  /** Every coin in the wallet worth about $1 or more, SOL and dollars too, the most valuable first. */
  list(wallet: string): Promise<OwnCoin[]>;
  /** The wallet just bought: read its coins afresh next time. */
  bought(wallet: string): void;
}

export interface CoinsDeps {
  db: Db;
  coingecko: Pick<CoinGeckoService, 'cg'>;
  market: Pick<MarketService, 'getTokens'>;
  heat: Pick<HeatService, 'crowd'>;
  /** Reads SOL straight from Solana when CoinGecko's list has none. */
  chain?: Pick<ChainService, 'getBalances'>;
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
/** What CoinGecko lists, and the SOL that Solana reports. */
type Holding = { coins: Owned[]; sol: number | null };

/** Paying money and parked SOL: no one "buys" these, so what the crowd does says nothing about them. */
const noCrowd = (mint: string) => isExcludedMint(mint);

export function createCoins({ db, coingecko, market, heat, chain, now }: CoinsDeps): CoinsService {
  const owned = new TtlCache<Holding>({ now });
  /** Wallets that bought lately, until when. Only in memory, like their coins. */
  const recent = new TtlCache<true>({ now });
  const request = { params: {} as Record<string, string>, query: { networks: 'solana', per_page: 100 } };

  async function load(wallet: string): Promise<Holding> {
    if (!(await takeCredit(db, 'coins', BUDGET, Math.floor(now() / 1000)))) {
      throw new ApiError(503, 'BUSY', 'Too many people are looking right now. Please try again later.');
    }
    const params = { address: wallet };
    const [[{ data }, pnl], lamports] = await Promise.all([
      Promise.all([
        coingecko.cg({ ...request, path: '/onchain/wallets/{address}/balances', params, schema: balancesResponse }),
        // Nice to have. The rest works without it.
        coingecko.cg({ ...request, path: '/onchain/wallets/{address}/pnl', params, schema: pnlResponse }).catch(() => null),
      ]).catch(() => {
        throw new ApiError(502, 'UPSTREAM_ERROR', 'We could not read your coins right now.');
      }),
      // Nice to have too: CoinGecko may leave SOL out.
      chain ? chain.getBalances(wallet).then((b) => b.sol).catch(() => null) : Promise.resolve(null),
    ]);
    const paid = new Map(pnl?.data.attributes.token_stats?.map((t) => [t.address, t.average_buy_price_usd]));
    // SOL can come as itself or wrapped. Both are SOL to the person.
    const byMint = new Map<string, Owned>();
    for (const b of data.attributes.balances) {
      if (b.balance === null || b.value_usd === null) continue;
      const mint = b.address === NATIVE_SOL_ADDRESS ? WSOL_MINT : b.address;
      const average = paid.get(b.address) ?? null;
      const before = byMint.get(mint);
      byMint.set(mint, {
        mint,
        amount: (before?.amount ?? 0) + b.balance,
        valueUsd: (before?.valueUsd ?? 0) + b.value_usd,
        paid: before?.paid ?? (average !== null && average > 0 ? average : null),
      });
    }
    const coins = [...byMint.values()]
      .filter((c) => c.valueUsd >= MIN_VALUE_USD)
      .sort((a, b) => b.valueUsd - a.valueUsd)
      .slice(0, MAX_COINS + 8);
    const sol = lamports === null ? null : Number(lamports) / 10 ** SOL_DECIMALS;
    return { coins, sol };
  }

  return {
    async list(wallet) {
      let holding = owned.get(wallet);
      if (holding === undefined) {
        holding = await owned.wrap(wallet, CACHE_MS, () => load(wallet));
        if (!holding.coins.length || recent.has(wallet)) owned.set(wallet, holding, SHORT_CACHE_MS);
      }
      const { coins, sol } = holding;
      const details = await market.getTokens([WSOL_MINT, ...coins.map((c) => c.mint)]);
      const solPrice = details.get(WSOL_MINT)?.price ?? null;
      const all = [...coins];
      if (!all.some((c) => c.mint === WSOL_MINT) && sol !== null && solPrice !== null && sol * solPrice >= MIN_VALUE_USD) {
        all.push({ mint: WSOL_MINT, amount: sol, valueUsd: sol * solPrice, paid: null });
      }
      if (!all.length) return [];
      const empty: TokenDetails = { symbol: null, name: null, image: null, price: null, change24h: null };
      const rows = await Promise.all(
        all.map(async (c) => {
          const token = details.get(c.mint) ?? empty;
          // Wrapped or not, it is SOL.
          const named = c.mint === WSOL_MINT ? { ...token, symbol: 'SOL', name: 'Solana' } : token;
          return { ...c, ...named, crowd: noCrowd(c.mint) ? null : await heat.crowd(c.mint) };
        }),
      );
      // A coin without a name cannot be recognised, and airdropped spam often has none.
      return rows
        .filter((c) => c.symbol !== null)
        .sort((a, b) => b.valueUsd - a.valueUsd)
        .slice(0, MAX_COINS);
    },
    bought(wallet) {
      owned.delete(wallet);
      recent.set(wallet, true, AFTER_BUY_MS);
    },
  };
}
