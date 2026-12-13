import { findClues, hasClues, isExcludedMint, isParked, toNumber, WSOL_MINT, type AskClues } from '@thermal/shared';
import { z } from 'zod';
import { takeCredit } from '../db/pulse.js';
import type { Db } from '../db/types.js';
import { isSolanaAddress } from '../lib/address.js';
import type { Logger } from '../lib/logger.js';
import type { CoinGeckoService } from './coingecko.js';
import type { CrowdStats, HeatService } from './heat.js';
import type { MarketService, TokenDetails } from './market.js';

const TIMEOUT_MS = 6_000;
/** A post is a few hundred letters. Anything longer is not one. */
const MAX_BYTES = 400_000;
const MAX_COINS = 6;
const CACHE_MS = 5 * 60_000;
/** For everyone together. One question costs about 3. */
const BUDGET = { max: 2000, perDay: 4000 };

export interface AskedCoin extends TokenDetails {
  mint: string;
  crowd: CrowdStats | null;
  /** Coins found by the same name, this one included. Above 1, a name proves nothing. */
  sameName: number;
  /** Has a page on CoinGecko. Only known when it was found by name. */
  listed: boolean | null;
}

export interface Answer {
  coins: AskedCoin[];
  /** Only a name was given, so this is our best guess, the one most real people bought first. */
  byName: boolean;
  /** A post was opened to find the coin. */
  readPost: boolean;
}

export interface AskService {
  ask(text: string): Promise<Answer>;
}

export interface AskDeps {
  db: Db;
  coingecko: Pick<CoinGeckoService, 'cg'>;
  market: Pick<MarketService, 'getTokens'>;
  heat: Pick<HeatService, 'crowd'>;
  logger: Logger;
  /** Epoch ms. */
  now: () => number;
  fetch?: typeof fetch;
}

const ref = z.object({ data: z.object({ id: z.string() }) });
const poolsResponse = z.object({
  data: z.array(
    z.object({
      attributes: z.object({ address: z.string(), volume_usd: z.object({ h24: z.unknown() }).nullish() }),
      relationships: z.object({ base_token: ref, quote_token: ref.nullish() }),
    }),
  ),
  included: z
    .array(z.object({ id: z.string(), attributes: z.object({ address: z.string(), symbol: z.string().nullish(), coingecko_coin_id: z.string().nullish() }) }))
    .nullish(),
});
const coinResponse = z.object({ platforms: z.record(z.string(), z.string().nullish()).nullish() });
const dexResponse = z.object({ pairs: z.array(z.object({ baseToken: z.object({ address: z.string() }) })).nullish() });
const oembed = z.object({ html: z.string() });

const mintOf = (id: string) => id.replace(/^solana_/, '');

/** Letters and links of a piece of HTML, as plain text. It is only searched for clues, never shown. */
const plain = (html: string): string =>
  html
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?36;/g, '$');

const merge = (a: AskClues, b: AskClues): AskClues =>
  Object.fromEntries(Object.keys(a).map((key) => [key, [...new Set([...a[key as keyof AskClues], ...b[key as keyof AskClues]])]])) as unknown as AskClues;

export function createAsk(deps: AskDeps): AskService {
  const { db, coingecko, market, heat, logger, now } = deps;
  const doFetch = deps.fetch ?? fetch;
  const answers = new Map<string, { at: number; found: Promise<Found> }>();

  /**
   * Opens one page on a site from the fixed list below. The address is always put together here from checked
   * parts, redirects are never followed, and the answer is cut off when it gets too long.
   */
  async function open(url: string, redirect: 'error' | 'manual' = 'error'): Promise<Response | null> {
    try {
      const res = await doFetch(url, {
        redirect,
        headers: { accept: 'application/json, text/html' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return Number(res.headers.get('content-length') ?? 0) > MAX_BYTES ? null : res;
    } catch {
      // The host only: what people ask about stays out of the log.
      logger.info('ask: page not read', { host: new URL(url).host });
      return null;
    }
  }
  const textOf = async (res: Response | null) => (res?.ok ? (await res.text().catch(() => '')).slice(0, MAX_BYTES) : '');
  const jsonOf = async <T extends z.ZodType>(res: Response | null, schema: T): Promise<z.output<T> | null> => {
    const text = await textOf(res);
    try {
      return schema.safeParse(JSON.parse(text)).data ?? null;
    } catch {
      return null;
    }
  };

  async function readPost(post: string): Promise<string> {
    if (post.startsWith('https://x.com/')) {
      const res = await open(`https://publish.x.com/oembed?omit_script=1&url=${encodeURIComponent(post)}`);
      // The link at the end leads to the post itself.
      return plain((await jsonOf(res, oembed))?.html ?? '').replaceAll(post, ' ');
    }
    const html = await textOf(await open(`${post}?embed=1`));
    const message = /tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
    return plain(message);
  }

  /** Where a short link leads. The place itself is not opened. */
  const unfold = async (link: string) => (await open(link, 'manual'))?.headers.get('location') ?? '';

  const pools = (path: string, rest: { params?: Record<string, string>; query: Record<string, string> }) =>
    coingecko.cg({ path, ...rest, schema: poolsResponse }).catch(() => ({ data: [], included: [] }));

  /** The token of a pool that is not just the money side. */
  const coinOf = ({ relationships: r }: z.output<typeof poolsResponse>['data'][number]): string | null => {
    const base = mintOf(r.base_token.data.id);
    const quote = r.quote_token ? mintOf(r.quote_token.data.id) : null;
    return !isExcludedMint(base) ? base : quote && !isExcludedMint(quote) ? quote : null;
  };

  async function fromAddresses(addresses: string[]): Promise<string[]> {
    const real = addresses.filter((a) => isSolanaAddress(a) && !isExcludedMint(a));
    if (!real.length) return [];
    const known = await market.getTokens(real);
    const isToken = (a: string) => known.get(a)?.symbol != null;
    const others = real.filter((a) => !isToken(a));
    const asPools = others.length
      ? await pools('/onchain/networks/solana/pools/multi/{addresses}', {
          params: { addresses: others.join(',') },
          query: { include: 'base_token,quote_token' },
        })
      : { data: [] };
    const byPool = new Map(asPools.data.map((p) => [p.attributes.address, coinOf(p)]));
    // In the order they were written. Somebody's wallet is neither, and drops out here.
    return real.flatMap((a) => (isToken(a) ? [a] : (byPool.get(a) ?? [])));
  }

  /** Everyone can copy a name, and make up trades and money for the copy as well. Real people are harder to copy. */
  async function fromTicker(ticker: string): Promise<Named[]> {
    const { data, included } = await pools('/onchain/search/pools', { query: { query: ticker, network: 'solana', include: 'base_token' } });
    const tokens = new Map(included?.map((t) => [t.id, t.attributes]));
    const volume = new Map<string, number>();
    const listed = new Set<string>();
    for (const p of data) {
      const { id } = p.relationships.base_token.data;
      if (tokens.get(id)?.symbol?.toUpperCase() !== ticker) continue;
      const mint = mintOf(id);
      if (tokens.get(id)?.coingecko_coin_id) listed.add(mint);
      volume.set(mint, (volume.get(mint) ?? 0) + Math.max(0, toNumber(p.attributes.volume_usd?.h24) ?? 0));
    }
    const named = await Promise.all(
      [...volume].map(async ([mint, usd]): Promise<Named> => ({
        mint,
        volume: usd,
        listed: listed.has(mint),
        buyers: (await heat.crowd(mint))?.buyers ?? 0,
        sameName: volume.size,
      })),
    );
    return named.sort((a, b) => b.buyers - a.buyers || Number(b.listed) - Number(a.listed) || b.volume - a.volume);
  }

  type Named = { mint: string; volume: number; listed: boolean; buyers: number; sameName: number };
  type Found = { mints: string[]; byName: boolean; readPost: boolean; named: Map<string, Named> };

  async function find(text: string): Promise<Found> {
    const nothing: Found = { mints: [], byName: false, readPost: false, named: new Map() };
    let clues = findClues(text);
    if (!hasClues(clues)) return nothing;
    if (!(await takeCredit(db, 'ask', BUDGET, Math.floor(now() / 1000)))) return nothing;

    const opened = (await Promise.all(clues.posts.map(readPost))).join(' ');
    clues = merge(clues, { ...findClues(opened), posts: [] });
    const unfolded = (await Promise.all(clues.shortLinks.slice(0, 3).map(unfold))).join(' ');
    clues = merge(clues, { ...findClues(unfolded), posts: [], shortLinks: [] });

    const [dex, coins] = await Promise.all([
      Promise.all(
        clues.dexscreener.slice(0, 3).map(async (pair) => {
          const res = await open(`https://api.dexscreener.com/latest/dex/pairs/solana/${encodeURIComponent(pair)}`);
          return (await jsonOf(res, dexResponse))?.pairs?.[0]?.baseToken.address ?? [];
        }),
      ),
      Promise.all(
        clues.coinIds.slice(0, 3).map(async (id) => {
          const query = { localization: 'false', tickers: 'false', market_data: 'false', community_data: 'false', developer_data: 'false' };
          const coin = await coingecko.cg({ path: '/coins/{id}', params: { id }, query, schema: coinResponse }).catch(() => null);
          return coin?.platforms?.solana ?? [];
        }),
      ),
    ]);
    const mints = [...new Set(await fromAddresses([...clues.addresses, ...dex.flat(), ...coins.flat()].slice(0, 12)))];
    if (mints.length) return { ...nothing, mints: mints.slice(0, MAX_COINS), readPost: opened !== '' };

    // Only names. The likeliest coin of each name first, then its copies.
    const ranked = await Promise.all(clues.tickers.slice(0, 3).map(fromTicker));
    const turns = Array.from({ length: MAX_COINS }, (_, i) => ranked.flatMap((list) => list[i] ?? [])).flat();
    return {
      mints: turns.slice(0, MAX_COINS).map((t) => t.mint),
      byName: turns.length > 0,
      readPost: opened !== '',
      named: new Map(turns.map((t) => [t.mint, t])),
    };
  }

  return {
    async ask(text) {
      const key = text.trim();
      const t = now();
      for (const [k, v] of answers) if (t - v.at > CACHE_MS || answers.size > 500) answers.delete(k);
      let entry = answers.get(key);
      if (!entry) answers.set(key, (entry = { at: t, found: find(key) }));
      const { mints, byName, readPost: opened, named } = await entry.found;

      const details = await market.getTokens([WSOL_MINT, ...mints]);
      const solPrice = details.get(WSOL_MINT)?.price ?? null;
      const empty: TokenDetails = { symbol: null, name: null, image: null, price: null, change24h: null };
      const coins = await Promise.all(
        mints.map(async (mint) => ({
          mint,
          ...(details.get(mint) ?? empty),
          crowd: await heat.crowd(mint),
          sameName: named.get(mint)?.sameName ?? 1,
          listed: named.get(mint)?.listed ?? null,
        })),
      );
      // Dollars and staked SOL are not what anyone asks about, unless there is nothing else.
      const bets = coins.filter((c) => !isParked(c, solPrice));
      return { coins: bets.length ? bets : coins, byName, readPost: opened };
    },
  };
}
