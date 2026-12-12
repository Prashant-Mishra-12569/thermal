import { silentLogger, type Logger } from '../../src/lib/logger.js';
import { createCoinGecko } from '../../src/services/coingecko.js';

export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export interface FakeRow {
  tx: string;
  /** Unix seconds. */
  ts: number;
  from?: string;
  to: string;
  given?: number;
  received?: number;
  priceTo?: number;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Fake CoinGecko API behind the real client. Filters by from/to and pages newest first, like the real one. */
export function fakeCoinGecko(logger: Logger = silentLogger) {
  const trades = new Map<string, FakeRow[]>();
  const tokens = new Map<string, { name: string; symbol: string; image: string; price: string; change: string }>();
  const calls: URL[] = [];
  const state = {
    /** Return a status to fail this request. */
    fail: (_url: URL): number | undefined => undefined,
    pageSize: 300,
    trending: { data: [], included: [] } as unknown,
    beforeReply: async (_url: URL) => {},
    /** Replies by the end of the path, for example "/info". */
    routes: new Map<string, unknown>(),
  };

  const fetchFake = async (input: string) => {
    const url = new URL(input);
    calls.push(url);
    const status = state.fail(url);
    if (status) return json({}, status);
    await state.beforeReply(url);
    for (const [end, body] of state.routes) if (url.pathname.endsWith(end)) return json(body);
    const wallet = /\/wallets\/(\w+)\/trades$/.exec(url.pathname)?.[1];
    if (wallet) {
      const time = (name: string) => Date.parse(`${url.searchParams.get(name)}Z`) / 1000;
      const rows = (trades.get(wallet) ?? [])
        .filter((r) => r.ts >= time('from') && r.ts <= time('to'))
        .sort((a, b) => b.ts - a.ts);
      const start = Number(url.searchParams.get('cursor') ?? 0);
      const end = start + Math.min(state.pageSize, Number(url.searchParams.get('per_page')));
      return json({
        data: rows.slice(start, end).map((r) => ({
          attributes: {
            kind: 'sell', // relative to the pool: must never matter
            block_timestamp: new Date(r.ts * 1000).toISOString(),
            tx_hash: r.tx,
            pool_address: 'pool1',
            from_token_address: r.from ?? USDC,
            to_token_address: r.to,
            from_token_amount: String(r.given ?? 10),
            to_token_amount: String(r.received ?? 10),
            price_to_in_usd: String(r.priceTo ?? 1),
            volume_in_usd: '10',
            is_anomalous: false,
          },
        })),
        meta: { next_cursor: end < rows.length ? String(end) : null },
      });
    }
    const addresses = decodeURIComponent(url.pathname.split('/').at(-1) ?? '').split(',');
    const known = addresses.flatMap((a) => (tokens.has(a) ? [[a, tokens.get(a)!] as const] : []));
    if (url.pathname.includes('/tokens/multi/')) {
      return json({
        data: known.map(([address, t]) => ({
          attributes: { address, name: t.name, symbol: t.symbol, image_url: t.image },
        })),
      });
    }
    if (url.pathname.includes('/token_price/')) {
      return json({
        data: {
          attributes: {
            token_prices: Object.fromEntries(known.map(([a, t]) => [a, t.price])),
            h24_price_change_percentage: Object.fromEntries(known.map(([a, t]) => [a, t.change])),
          },
        },
      });
    }
    if (url.pathname.endsWith('/trending_pools')) return json(state.trending);
    return json({}, 404);
  };

  const service = createCoinGecko({
    baseUrl: 'https://cg.test/api/v3',
    apiKey: 'test-key-value',
    logger,
    sleep: async () => {},
    fetch: fetchFake as unknown as typeof fetch,
  });
  return {
    service,
    trades,
    tokens,
    calls,
    state,
    tradeCalls: (wallet?: string) => calls.filter((u) => u.pathname.includes(`/wallets/${wallet ?? ''}`)),
  };
}
