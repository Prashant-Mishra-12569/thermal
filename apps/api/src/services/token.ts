import {
  buildSafetyCard,
  isoToUnix,
  liquidityEventsResponseSchema,
  tokenInfoResponseSchema,
  toNumber,
  topHoldersResponseSchema,
  type HeatWindow,
  type LiquidityEvent,
  type SafetyCheck,
  type SafetyCheckId,
  type TokenInfo,
  type TopHolder,
  type Verdict,
} from '@thermal/shared';
import { z } from 'zod';
import { TtlCache } from '../lib/cache.js';
import { PartCache } from '../lib/parts.js';
import type { ChainService } from './chain.js';
import { CoinGeckoError, type CoinGeckoService } from './coingecko.js';
import type { HeatScope, HeatService, LocalStats } from './heat.js';
import type { MarketService, TokenDetails } from './market.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DAY_SEC = 86_400;
const EVENTS_PER_PAGE = 50;
const TRADE_SAMPLE = 300;

/** Without these, a card with only green lines would promise more than was checked. */
const NEEDED_FOR_HEALTHY: readonly SafetyCheckId[] = ['mint_authority', 'freeze_authority', 'top_holders', 'liquidity'];

export interface TokenBundle {
  token: TokenDetails & { mint: string; decimals: number | null };
  /** Last 24 h, oldest first. `t` is the start of the hour (unix seconds), `p` its closing price in USD. */
  chart: { t: number; p: number }[] | null;
  local: LocalStats;
  safety: { verdict: Verdict; checks: SafetyCheck[]; someUnavailable: boolean };
  pool: { address: string; dex: string | null; url: string } | null;
  /** Unix seconds when the token and pool data was loaded. */
  updatedAt: number;
  /** True when some part is an older copy, because a newer one could not be loaded. */
  stale: boolean;
}

export interface TokenService {
  /** Null for an unknown token. Parts that cannot be loaded are null. */
  bundle(mint: string, scope: HeatScope, window: HeatWindow): Promise<TokenBundle | null>;
}

const numeric = z.unknown().transform(toNumber);
const text = z.string().trim().min(1).nullish().catch(null).transform((v) => v ?? null);

const poolItem = z.object({
  attributes: z.object({
    address: z.string(),
    reserve_in_usd: numeric,
    base_token_liquidity_usd: numeric,
    quote_token_liquidity_usd: numeric,
    pool_created_at: text,
  }),
  relationships: z
    .object({ dex: z.object({ data: z.object({ id: z.string() }) }) })
    .nullish()
    .catch(null),
});

const tokenResponse = z.object({
  data: z.object({
    attributes: z.object({
      name: text,
      symbol: text,
      decimals: z.number().int().min(0).max(255).nullish().catch(null),
      image_url: text,
      price_usd: numeric,
    }),
  }),
  included: z.array(poolItem).nullish(),
});

const poolsResponse = z.object({
  data: z.array(z.object({ attributes: z.object({ pool_created_at: text }) })),
  included: z
    .array(z.object({ id: z.string(), type: z.string(), attributes: z.looseObject({ name: text }) }))
    .nullish()
    .catch(null),
});

const chartResponse = z.object({
  data: z.object({ attributes: z.object({ ohlcv_list: z.array(z.array(z.number())) }) }),
});

const tradesResponse = z.object({
  data: z.array(z.object({ attributes: z.object({ is_anomalous: z.boolean() }) })),
});

export interface MainPool {
  address: string;
  dex: string | null;
  /** USD that is really there to trade with. */
  depth: number | null;
  createdAt: string | null;
}

/**
 * Reported liquidity counts the pool's own token at its own price, so a scam can report billions with a
 * few dollars on the other side. When one side is almost empty, only twice that side counts.
 */
export function poolDepth(reserve: number | null, base: number | null, quote: number | null): number | null {
  if (reserve === null || base === null || quote === null) return reserve;
  const smaller = Math.max(0, Math.min(base, quote));
  return smaller * 10 < reserve ? smaller * 2 : reserve;
}

interface TokenPart {
  details: Omit<TokenDetails, 'change24h'> & { decimals: number | null };
  /** Deepest of the token's top pools. */
  pool: MainPool | null;
  /** First trading day among the top pools. */
  oldest: string | null;
}

const earliest = (dates: readonly (string | null)[]): string | null =>
  dates.reduce((min, d) => {
    const t = isoToUnix(d);
    return t !== null && (min === null || t < isoToUnix(min)!) ? d : min;
  }, null);

export interface TokenDeps {
  coingecko: Pick<CoinGeckoService, 'cg'>;
  market: Pick<MarketService, 'getTokens'>;
  heat: Pick<HeatService, 'token'>;
  chain: Pick<ChainService, 'getMint'>;
  /** Epoch ms. */
  now: () => number;
  waitMs?: number;
}

export function createTokens({ coingecko, market, heat, chain, now, waitMs }: TokenDeps): TokenService {
  const part = <T>(freshMs: number, keepMs: number) => new PartCache<T>({ freshMs, keepMs, now, ...(waitMs ? { waitMs } : {}) });
  /** `null` inside a part means "CoinGecko does not know this token". */
  const tokens = part<TokenPart | null>(MINUTE, 15 * MINUTE);
  const infos = part<TokenInfo>(HOUR, DAY);
  const holders = part<TopHolder[]>(HOUR, DAY);
  const histories = part<{ oldest: string | null; dexNames: Map<string, string> }>(DAY, 7 * DAY);
  const charts = part<{ t: number; p: number }[]>(5 * MINUTE, HOUR);
  const events = part<LiquidityEvent[]>(15 * MINUTE, HOUR);
  const trades = part<{ total: number; anomalous: number }>(15 * MINUTE, HOUR);
  /** Exchanges whose liquidity events CoinGecko does not track. Saves a call per pool. */
  const untracked = new TtlCache<true>({ now });

  const token = (mint: string) =>
    tokens.get(mint, async () => {
      try {
        const { data, included } = await coingecko.cg({
          path: '/onchain/networks/solana/tokens/{address}',
          params: { address: mint },
          query: { include: 'top_pools', include_composition: 'true' },
          schema: tokenResponse,
        });
        const a = data.attributes;
        const pools = (included ?? []).map(({ attributes: p, relationships }): MainPool => ({
          address: p.address,
          dex: relationships?.dex.data.id ?? null,
          depth: poolDepth(p.reserve_in_usd, p.base_token_liquidity_usd, p.quote_token_liquidity_usd),
          createdAt: p.pool_created_at,
        }));
        return {
          details: { name: a.name, symbol: a.symbol, image: a.image_url, price: a.price_usd, decimals: a.decimals ?? null },
          pool: pools.reduce<MainPool | null>((best, p) => (best && (best.depth ?? -1) >= (p.depth ?? -1) ? best : p), null),
          oldest: earliest(pools.map((p) => p.createdAt)),
        };
      } catch (err) {
        if (err instanceof CoinGeckoError && err.status === 404) return null;
        throw err;
      }
    });

  const info = (mint: string) =>
    infos.get(mint, async () => {
      const { data } = await coingecko.cg({
        path: '/onchain/networks/solana/tokens/{address}/info',
        params: { address: mint },
        schema: tokenInfoResponseSchema,
      });
      return data.attributes;
    });

  const topHolders = (mint: string) =>
    holders.get(mint, async () => {
      const { data } = await coingecko.cg({
        path: '/onchain/networks/solana/tokens/{address}/top_holders',
        params: { address: mint },
        query: { holders: 10 },
        schema: topHoldersResponseSchema,
      });
      return data.attributes.holders;
    });

  /** The token page lists only 3 pools, often newer than the token. This list has 20. */
  const history = (mint: string) =>
    histories.get(mint, async () => {
      const { data, included } = await coingecko.cg({
        path: '/onchain/networks/solana/tokens/{address}/pools',
        params: { address: mint },
        query: { include: 'dex' },
        schema: poolsResponse,
      });
      return {
        oldest: earliest(data.map((p) => p.attributes.pool_created_at)),
        dexNames: new Map(included?.flatMap((i) => (i.type === 'dex' && i.attributes.name ? [[i.id, i.attributes.name]] : []))),
      };
    });

  const chart = (mint: string, pool: string) =>
    charts.get(`${mint}:${pool}`, async () => {
      const { data } = await coingecko.cg({
        path: '/onchain/networks/solana/pools/{pool}/ohlcv/hour',
        params: { pool },
        // `token` makes sure the price is the token's own, whichever side of the pool it is on.
        query: { limit: 24, currency: 'usd', token: mint },
        schema: chartResponse,
      });
      return data.attributes.ohlcv_list
        .flatMap(([t, , , , p]) => (t !== undefined && p !== undefined && p > 0 ? [{ t, p }] : []))
        .sort((a, b) => a.t - b.t);
    });

  const removals = (pool: MainPool) => {
    const { address, dex, depth } = pool;
    if (!depth || (dex && untracked.has(dex))) return null;
    return events.get(address, async () => {
      try {
        const { data, meta } = await coingecko.cg({
          path: '/onchain/networks/solana/pools/{pool}/liquidity_events',
          params: { pool: address },
          // Only removals of more than a quarter of what is left can matter to the check; a fifth leaves room.
          query: { kind: 'remove', volume_in_usd_greater_than: Math.max(1, Math.floor(depth / 5)), per_page: EVENTS_PER_PAGE },
          schema: liquidityEventsResponseSchema,
        });
        const list: LiquidityEvent[] = data.map((e) => e.attributes);
        const last = isoToUnix(list.at(-1)?.block_timestamp);
        // More pages within the day: an unreadable event tells the check that something is missing.
        if (meta?.next_cursor && (last === null || last > now() / 1000 - DAY_SEC)) list.push({ kind: 'remove' });
        return list;
      } catch (err) {
        if (dex && err instanceof CoinGeckoError && err.status === 400) untracked.set(dex, true, 6 * HOUR);
        throw err;
      }
    });
  };

  const tradeSample = (mint: string) =>
    trades.get(mint, async () => {
      const { data } = await coingecko.cg({
        path: '/onchain/networks/solana/tokens/{address}/trades',
        params: { address: mint },
        query: { include_anomalous: 'true', per_page: TRADE_SAMPLE },
        schema: tradesResponse,
      });
      return { total: data.length, anomalous: data.filter((t) => t.attributes.is_anomalous).length };
    });

  /** CoinGecko has no authorities for some tokens (Token-2022): the mint account itself always has them. */
  async function withAuthorities(mint: string, known: TokenInfo | undefined): Promise<TokenInfo | null> {
    if (known && known.mint_authority != null && known.freeze_authority != null) return known;
    const onChain = await chain.getMint(mint).catch(() => null);
    if (!onChain) return known ?? null;
    return {
      ...known,
      mint_authority: known?.mint_authority ?? onChain.mintAuthority ?? 'no',
      freeze_authority: known?.freeze_authority ?? onChain.freezeAuthority ?? 'no',
    };
  }

  return {
    async bundle(mint, scope, window) {
      // First, because the pool comes from here, and so that a made-up address costs one call instead of eight.
      const t = await token(mint);
      if (t && !t.value) return null;
      const pool = t?.value?.pool ?? null;

      const infoPart = info(mint);
      const [i, tokenInfo, h, past, c, e, sample, prices, local] = await Promise.all([
        infoPart,
        infoPart.then((p) => withAuthorities(mint, p?.value)),
        infoPart.then((p) => (p?.value.holders?.distribution_percentage?.top_10 == null ? topHolders(mint) : null)),
        history(mint),
        pool && chart(mint, pool.address),
        pool && removals(pool),
        tradeSample(mint),
        market.getTokens([mint]),
        heat
          .token(mint, scope, window)
          .catch((): LocalStats => ({ buyers: null, trend: null, area: scope.scope === 'all' ? 'all' : 'near' })),
      ]);

      const found = t?.value ?? null;
      const listed = prices.get(mint);
      const nowSec = Math.floor(now() / 1000);

      const card = buildSafetyCard({
        now: nowSec,
        tokenInfo,
        topHolders: h?.value ?? null,
        pool: pool && {
          address: pool.address,
          reserve_in_usd: pool.depth,
          // When the token started trading, not when its current main pool opened.
          pool_created_at: earliest([past?.value.oldest ?? null, found?.oldest ?? null]),
        },
        liquidityEvents: e?.value ?? null,
        trades: sample?.value ?? null,
      });
      const complete = NEEDED_FOR_HEALTHY.every((id) => card.checks.some((check) => check.id === id));

      const points = c?.value.filter((p) => p.t > nowSec - DAY_SEC) ?? [];
      return {
        token: {
          mint,
          symbol: listed?.symbol ?? found?.details.symbol ?? null,
          name: listed?.name ?? found?.details.name ?? null,
          image: listed?.image ?? (found?.details.image?.startsWith('https://') ? found.details.image : null),
          decimals: found?.details.decimals ?? null,
          price: listed?.price ?? found?.details.price ?? null,
          change24h: listed?.change24h ?? null,
        },
        chart: points.length ? points : null,
        local,
        safety: {
          verdict: card.verdict === 'healthy' && !complete ? 'careful' : card.verdict,
          checks: card.checks,
          someUnavailable: card.someUnavailable,
        },
        pool: pool && {
          address: pool.address,
          dex: (pool.dex && past?.value.dexNames.get(pool.dex)) ?? pool.dex,
          url: `https://www.geckoterminal.com/solana/pools/${pool.address}?utm_source=thermal&utm_medium=referral`,
        },
        updatedAt: Math.floor((t?.at ?? now()) / 1000),
        stale: [t, i, h, past, c, e, sample].some((p) => p?.stale),
      };
    },
  };
}
