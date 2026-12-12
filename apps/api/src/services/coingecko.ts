import { z } from 'zod';
import { isSolanaAddress } from '../lib/address.js';
import type { TtlCache } from '../lib/cache.js';
import type { Logger } from '../lib/logger.js';

const TIMEOUT_MS = 8_000;
const MAX_RETRIES = 2;
const MAX_BACKOFF_MS = 5_000;
export const MAX_TRADE_SPAN_MS = 30 * 24 * 60 * 60 * 1000;

export type CoinGeckoErrorCode =
  | 'NOT_CONFIGURED'
  | 'INVALID_ARGUMENT'
  | 'RATE_LIMITED'
  | 'HTTP_ERROR'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'INVALID_RESPONSE';

export class CoinGeckoError extends Error {
  constructor(
    /** HTTP status, or 0 when there was no usable response. */
    readonly status: number,
    readonly code: CoinGeckoErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CoinGeckoError';
  }
}

export interface CgRequest<T extends z.ZodType> {
  /** Path template, e.g. /onchain/networks/solana/tokens/{address}. This is what gets logged. */
  path: string;
  params?: Record<string, string>;
  query?: Record<string, string | number | undefined>;
  schema: T;
  /** Cache the validated response for this long. Omit for no caching. */
  ttlMs?: number;
}

export interface CoinGeckoOptions {
  baseUrl: string;
  apiKey: string | undefined;
  logger: Logger;
  cache?: TtlCache;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export interface WalletTrade {
  /** Relative to the pool, not the wallet. Use fromToken/toToken for direction. */
  kind: string;
  /** Unix seconds. */
  blockTs: number;
  txHash: string;
  pool: string;
  /** What the wallet gave. */
  fromToken: string;
  /** What the wallet received. */
  toToken: string;
  fromAmount: number | null;
  toAmount: number | null;
  volumeUsd: number | null;
  isAnomalous: boolean;
}

export interface WalletTradesOptions {
  /** Send both or neither. At most 30 days apart; neither means the last 7 days. */
  from?: Date;
  to?: Date;
  /** 1 to 300. Default 100. */
  perPage?: number;
  /** Default 10. */
  maxPages?: number;
  /** Checked after each page with everything fetched so far; true stops paging. */
  stopWhen?: (trades: readonly WalletTrade[]) => boolean;
}

export interface CoinGeckoService {
  cg<T extends z.ZodType>(request: CgRequest<T>): Promise<z.output<T>>;
  getWalletTrades(address: string, options?: WalletTradesOptions): Promise<WalletTrade[]>;
}

// Amounts arrive as decimal strings, up to about 50 digits.
const decimal = z
  .string()
  .regex(/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/)
  .transform(Number)
  .nullish()
  .transform((v) => v ?? null);

const tradeItem = z
  .object({
    attributes: z.object({
      kind: z.string(),
      block_timestamp: z.iso.datetime({ offset: true }),
      tx_hash: z.string().min(1),
      pool_address: z.string(),
      from_token_address: z.string(),
      to_token_address: z.string(),
      from_token_amount: decimal,
      to_token_amount: decimal,
      volume_in_usd: decimal,
      is_anomalous: z.boolean(),
    }),
  })
  .transform(
    ({ attributes: a }): WalletTrade => ({
      kind: a.kind,
      blockTs: Math.floor(Date.parse(a.block_timestamp) / 1000),
      txHash: a.tx_hash,
      pool: a.pool_address,
      fromToken: a.from_token_address,
      toToken: a.to_token_address,
      fromAmount: a.from_token_amount,
      toAmount: a.to_token_amount,
      volumeUsd: a.volume_in_usd,
      isAnomalous: a.is_anomalous,
    }),
  );

const tradesPage = z.object({
  data: z.array(tradeItem),
  meta: z.object({ next_cursor: z.string().nullish() }).nullish(),
});

/** UTC, YYYY-MM-DDTHH:MM. */
const isoMinute = (d: Date) => d.toISOString().slice(0, 16);

const isTimeout = (err: unknown) => err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');

function backoffMs(res: Response, attempt: number): number {
  const retryAfter = Number(res.headers.get('retry-after'));
  const wait = retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt;
  return Math.min(wait, MAX_BACKOFF_MS);
}

export function createCoinGecko(options: CoinGeckoOptions): CoinGeckoService {
  const { apiKey, logger, cache } = options;
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const base = options.baseUrl.replace(/\/+$/, '');

  async function request(url: string, endpoint: string, key: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const started = performance.now();
      const log = (level: 'info' | 'warn', status: number | string) =>
        logger[level]('coingecko', { endpoint, status, ms: Math.round(performance.now() - started) });
      let res: Response;
      let text: string;
      try {
        res = await doFetch(url, {
          headers: { accept: 'application/json', 'x-cg-pro-api-key': key },
          // Custom headers survive redirects, so never follow one with the key attached.
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
        text = await res.text();
      } catch (err) {
        // The original error is dropped on purpose: it may contain the full URL.
        const code = isTimeout(err) ? 'TIMEOUT' : 'NETWORK_ERROR';
        log('warn', code);
        throw new CoinGeckoError(0, code, `CoinGecko request failed: ${endpoint}`);
      }
      log(res.ok ? 'info' : 'warn', res.status);
      if (res.status === 429 && attempt < MAX_RETRIES) {
        await sleep(backoffMs(res, attempt));
        continue;
      }
      if (!res.ok) {
        const code = res.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR';
        throw new CoinGeckoError(res.status, code, `CoinGecko returned ${res.status}: ${endpoint}`);
      }
      try {
        return JSON.parse(text);
      } catch {
        throw new CoinGeckoError(res.status, 'INVALID_RESPONSE', `CoinGecko sent invalid JSON: ${endpoint}`);
      }
    }
  }

  async function cg<T extends z.ZodType>({ path, params, query, schema, ttlMs }: CgRequest<T>): Promise<z.output<T>> {
    if (!apiKey) throw new CoinGeckoError(0, 'NOT_CONFIGURED', 'COINGECKO_API_KEY is not set');
    const filled = path.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = params?.[name];
      if (!value) throw new CoinGeckoError(0, 'INVALID_ARGUMENT', `Missing path param: ${name}`);
      return encodeURIComponent(value);
    });
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) search.set(k, String(v));
    const url = `${base}${filled}${search.size ? `?${search}` : ''}`;

    const load = async (): Promise<z.output<T>> => {
      const parsed = schema.safeParse(await request(url, path, apiKey));
      if (parsed.success) return parsed.data;
      const fields = [...new Set(parsed.error.issues.map((i) => i.path.filter((p) => typeof p === 'string').join('.')))];
      logger.warn('coingecko response shape changed', { endpoint: path, fields: fields.slice(0, 5) });
      throw new CoinGeckoError(200, 'INVALID_RESPONSE', `CoinGecko response did not match: ${path}`);
    };
    return cache && ttlMs ? (cache.wrap(url, ttlMs, load) as Promise<z.output<T>>) : load();
  }

  async function getWalletTrades(address: string, opts: WalletTradesOptions = {}): Promise<WalletTrade[]> {
    const { from, to, perPage = 100, maxPages = 10, stopWhen } = opts;
    const invalid = (message: string) => new CoinGeckoError(0, 'INVALID_ARGUMENT', message);
    if (!isSolanaAddress(address)) throw invalid('Invalid wallet address');
    if (!from !== !to) throw invalid('from and to must be sent together');
    if (from && to) {
      const span = to.getTime() - from.getTime();
      if (!(span >= 0 && span <= MAX_TRADE_SPAN_MS)) throw invalid('from/to must span 0 to 30 days');
    }
    if (!Number.isInteger(perPage) || perPage < 1 || perPage > 300) throw invalid('perPage must be 1 to 300');

    const trades: WalletTrade[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < maxPages; page++) {
      const res = await cg({
        path: '/onchain/networks/solana/wallets/{address}/trades',
        params: { address },
        query: { from: from && isoMinute(from), to: to && isoMinute(to), per_page: perPage, cursor },
        schema: tradesPage,
      });
      trades.push(...res.data);
      const next = res.meta?.next_cursor;
      if (!next || next === cursor || stopWhen?.(trades)) break;
      cursor = next;
    }
    return trades;
  }

  return { cg, getWalletTrades };
}
