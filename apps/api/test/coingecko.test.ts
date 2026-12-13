import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { TtlCache } from '../src/lib/cache.js';
import { createCoinGecko, type CoinGeckoOptions } from '../src/services/coingecko.js';
import { captureLogger } from './helpers/log.js';
import { createWallet } from './helpers/wallet.js';

const KEY = 'test-key-value';
const wallet = createWallet().address;

const row = (txHash: string, over: Record<string, unknown> = {}) => ({
  id: txHash,
  type: 'trade',
  attributes: {
    kind: 'buy',
    block_number: 123,
    block_timestamp: '2026-12-12T04:43:15Z',
    tx_hash: txHash,
    tx_from_address: 'x',
    pool_address: 'pool1',
    from_token_address: 'mintA',
    to_token_address: 'mintB',
    from_token_amount: '1.5',
    to_token_amount: '0.12345678901234567890123456789012345678901234567890',
    price_to_in_usd: '346.27',
    volume_in_usd: '42.75',
    is_anomalous: false,
    ...over,
  },
});
const page = (rows: unknown[], next: string | null = null) => ({ data: rows, meta: { next_cursor: next } });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

function setup(respond: (url: URL, call: number) => Response | Promise<Response>, over: Partial<CoinGeckoOptions> = {}) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const sleep = vi.fn(async (_ms: number) => {});
  const log = captureLogger();
  const service = createCoinGecko({
    baseUrl: 'https://cg.test/api/v3',
    apiKey: KEY,
    logger: log.logger,
    sleep,
    fetch: (async (input: string, init: RequestInit) => {
      const url = new URL(input);
      calls.push({ url, init });
      return respond(url, calls.length);
    }) as typeof fetch,
    ...over,
  });
  return { service, calls, sleep, log };
}

describe('getWalletTrades', () => {
  it('sends the key header and the expected URL, and keeps only the needed fields', async () => {
    const { service, calls } = setup(() => json(page([row('t1')])));
    const to = new Date('2026-12-12T04:45:26.914Z');
    const from = new Date(to.getTime() - 30 * 86_400_000);
    const trades = await service.getWalletTrades(wallet, { from, to, perPage: 300 });

    expect(new Headers(calls[0]?.init.headers).get('x-cg-pro-api-key')).toBe(KEY);
    const url = calls[0]!.url;
    expect(url.pathname).toBe(`/api/v3/onchain/networks/solana/wallets/${wallet}/trades`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      from: '2026-11-12T04:45',
      to: '2026-12-12T04:45',
      per_page: '300',
    });
    const { block_number: _b, tx_from_address: _f, ...fields } = row('t1').attributes as Record<string, unknown>;
    expect(trades).toEqual([fields]);
  });

  it('follows the cursor until it is null', async () => {
    const { service, calls } = setup((_url, n) => json(page([row(`t${n}`)], n < 3 ? `c${n}` : null)));
    const trades = await service.getWalletTrades(wallet);
    expect(trades.map((t) => t.tx_hash)).toEqual(['t1', 't2', 't3']);
    expect(calls.map((c) => c.url.searchParams.get('cursor'))).toEqual([null, 'c1', 'c2']);
  });

  it('respects maxPages and stopWhen', async () => {
    const endless = () => setup((_url, n) => json(page([row(`t${n}`)], `c${n}`)));
    const a = endless();
    await a.service.getWalletTrades(wallet, { maxPages: 2 });
    expect(a.calls).toHaveLength(2);
    const b = endless();
    await b.service.getWalletTrades(wallet, { stopWhen: (t) => t.length >= 4 });
    expect(b.calls).toHaveLength(4);
  });

  it('rejects bad addresses and ranges before any request', async () => {
    const { service, calls } = setup(() => json(page([])));
    const now = new Date();
    for (const bad of ['', 'abc', '../../key', `${wallet}/x`, '0'.repeat(40), 'z'.repeat(44)]) {
      await expect(service.getWalletTrades(bad)).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    }
    await expect(service.getWalletTrades(wallet, { from: now })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    const from = new Date(now.getTime() - 31 * 86_400_000);
    await expect(service.getWalletTrades(wallet, { from, to: now })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(service.getWalletTrades(wallet, { perPage: 301 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(calls).toHaveLength(0);
  });

  it('fails with INVALID_RESPONSE when the shape is wrong', async () => {
    const { service } = setup(() => json(page([row('t1', { volume_in_usd: 'lots' })])));
    await expect(service.getWalletTrades(wallet)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});

describe('cg', () => {
  const schema = z.object({ ok: z.boolean() });

  it('retries a 429 with backoff, then succeeds', async () => {
    const { service, calls, sleep } = setup((_url, n) =>
      n === 1 ? json({}, 429, { 'retry-after': '2' }) : n === 2 ? json({}, 429) : json({ ok: true }),
    );
    expect(await service.cg({ path: '/x', schema })).toEqual({ ok: true });
    expect(calls).toHaveLength(3);
    expect(sleep.mock.calls.flat()).toEqual([2000, 1000]);
  });

  it('gives up after two retries', async () => {
    const { service, calls } = setup(() => json({}, 429));
    await expect(service.cg({ path: '/x', schema })).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    expect(calls).toHaveLength(3);
  });

  it('does not retry other errors', async () => {
    const { service, calls } = setup(() => json({ error: 'x' }, 500));
    await expect(service.cg({ path: '/x', schema })).rejects.toMatchObject({ status: 500, code: 'HTTP_ERROR' });
    expect(calls).toHaveLength(1);
  });

  it('times out', async () => {
    const { service } = setup(() => json({}), {
      timeoutMs: 20,
      fetch: ((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
          // Keeps the loop alive: the abort timer alone does not.
          setTimeout(() => {}, 200);
        })) as typeof fetch,
    });
    await expect(service.cg({ path: '/x', schema })).rejects.toMatchObject({ status: 0, code: 'TIMEOUT' });
  });

  it('reports invalid JSON and a missing key', async () => {
    const a = setup(() => new Response('<html>'));
    await expect(a.service.cg({ path: '/x', schema })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const b = setup(() => json({ ok: true }), { apiKey: undefined });
    await expect(b.service.cg({ path: '/x', schema })).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
    expect(b.calls).toHaveLength(0);
  });

  it('caches only when a ttl is given', async () => {
    const { service, calls } = setup(() => json({ ok: true }), { cache: new TtlCache() });
    await service.cg({ path: '/x', schema, ttlMs: 1000 });
    await service.cg({ path: '/x', schema, ttlMs: 1000 });
    expect(calls).toHaveLength(1);
    await service.cg({ path: '/x', schema });
    expect(calls).toHaveLength(2);
  });

  it('never puts the key or the full address in logs or errors', async () => {
    const replies = [json(page([row('t1')])), json({}, 500), json(page([row('t1', { kind: 1 })]))];
    const { service, log } = setup((url, n) => {
      const reply = replies[n - 1];
      if (!reply) throw new Error(`connect failed ${url} ${KEY}`);
      return reply;
    });
    let errors = '';
    for (let i = 0; i < 4; i++) await service.getWalletTrades(wallet).catch((e: Error) => (errors += `${e.stack} ${e.cause}`));
    expect(log.text()).toContain('/wallets/{address}/trades');
    expect(errors).toContain('CoinGeckoError');
    for (const text of [log.text(), errors]) {
      expect(text).not.toContain(KEY);
      expect(text).not.toContain(wallet);
    }
  });
});

it('warns about an error, but not about one that is an answer', async () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const { service } = setup(() => json({}, 400), { logger });
  const request = { path: '/x', schema: z.unknown() };
  await expect(service.cg(request)).rejects.toMatchObject({ status: 400 });
  await expect(service.cg({ ...request, expected: 400 })).rejects.toMatchObject({ status: 400 });
  expect([logger.warn.mock.calls.length, logger.info.mock.calls.length]).toEqual([1, 1]);
});
