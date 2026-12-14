import { cellToParent, gridDisk, latLngToCell } from 'h3-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { signSession } from '../src/lib/session.js';
import { powersOf, type HolderKind, type MintInfo } from '../src/services/chain.js';
import { createMarket } from '../src/services/market.js';
import { poolDepth } from '../src/services/token.js';
import { fakeCoinGecko } from './helpers/coingecko.js';
import { fakeJupiter } from './helpers/jupiter.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { clearAll, seedBuy, seedUser, seedViewer, viewerHeaders } from './helpers/seed.js';
import { createWallet } from './helpers/wallet.js';

const SECRET = 'unit-test-session-secret-0123456789';
const HOUR = 3600;
const DAY = 24 * HOUR;
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const HOME = latLngToCell(19.07, 72.87, 7);
const NEXT = gridDisk(HOME, 2).find((c) => c !== HOME && cellToParent(c, 6) === cellToParent(HOME, 6))!;
const FAR = latLngToCell(1.35, 103.82, 7);

let db: Db;
let clock: number;
let cg: ReturnType<typeof fakeCoinGecko>;
let log: ReturnType<typeof captureLogger>;
let app: ReturnType<typeof createApp>;
/** Shares their area and opened the map, so the map is open to them. */
let viewer: string;
let mintInfo: MintInfo | null;
let jup: ReturnType<typeof fakeJupiter>;
let kinds: (HolderKind | 'down')[];
const HOLDERS = Array.from({ length: 10 }, () => createWallet().address);
const topHolders = (percentage: string, over: Record<number, object> = {}) => ({
  data: { attributes: { holders: HOLDERS.map((address, i) => ({ rank: i + 1, address, label: null, percentage, ...over[i] })) } },
});

beforeAll(async () => {
  ({ db } = await createTestDb());
  await migrate(db);
});
afterAll(() => db.close());

const nowSec = () => Math.floor(clock / 1000);
const iso = (ago: number) => new Date((nowSec() - ago) * 1000).toISOString();
const route = (end: string, body: unknown) => cg.state.routes.set(end, body);
const pool = (address: string, reserve: number, over: Record<string, unknown> = {}) => ({
  id: `solana_${address}`,
  attributes: {
    address,
    reserve_in_usd: String(reserve),
    base_token_liquidity_usd: String(reserve / 2),
    quote_token_liquidity_usd: String(reserve / 2),
    pool_created_at: iso(30 * DAY),
    ...over,
  },
  relationships: { dex: { data: { id: 'orca', type: 'dex' } } },
});
const tokenData = (included: unknown[], over: Record<string, unknown> = {}) => ({
  data: { attributes: { address: BONK, name: 'Bonk', symbol: 'Bonk', decimals: 5, image_url: 'https://img.test/b.png', price_usd: '0.0000018', ...over } },
  included,
});
const tokenInfo = (over: Record<string, unknown> = {}) => ({
  data: {
    attributes: {
      address: BONK,
      is_honeypot: false,
      mint_authority: 'no',
      freeze_authority: 'no',
      gt_score: 88.4,
      developer_holding_percentage: '0.0',
      holders: { count: 1000, distribution_percentage: { top_10: '99' } },
      ...over,
    },
  },
});
const removal = (usd: number, ago: number) => ({
  attributes: { kind: 'remove', block_timestamp: iso(ago), volume_in_usd: String(usd) },
});

beforeEach(async () => {
  await clearAll(db);
  clock = Date.parse('2026-12-12T10:00:00Z');
  log = captureLogger();
  cg = fakeCoinGecko(log.logger);
  mintInfo = { decimals: 5, mintAuthority: null, freezeAuthority: null, powers: powersOf() };
  kinds = HOLDERS.map(() => 'wallet');
  jup = fakeJupiter(log.logger);
  jup.state.prices[BONK] = { usd: 0.0000018, decimals: 5 };
  route(`/tokens/${BONK}/top_holders`, topHolders('2'));
  cg.tokens.set(BONK, { name: 'Bonk', symbol: 'BONK', image: 'https://img.test/bonk.png', price: '0.0000019', change: '2.36' });
  route(`/tokens/${BONK}`, tokenData([pool('poolA', 100_000), pool('poolB', 900_000), pool('poolC', 300_000)]));
  route(`/tokens/${BONK}/info`, tokenInfo());
  route(`/tokens/${BONK}/pools`, {
    data: [{ attributes: { pool_created_at: iso(3 * 365 * DAY) } }, { attributes: { pool_created_at: iso(5 * DAY) } }],
    included: [{ id: 'orca', type: 'dex', attributes: { name: 'Orca' } }],
  });
  route(`/tokens/${BONK}/trades`, {
    data: Array.from({ length: 100 }, (_, i) => ({ attributes: { is_anomalous: i < 5 } })),
  });
  const hour = Math.floor(nowSec() / HOUR) * HOUR;
  route('/pools/poolB/ohlcv/hour', {
    data: { attributes: { ohlcv_list: [0, 1, 2, 30].map((h) => [hour - h * HOUR, 1, 1, 1, 10 - h, 500]) } },
  });
  route('/pools/poolB/liquidity_events', { data: [], meta: { next_cursor: null } });
  app = createApp({
    db,
    logger: log.logger,
    coingecko: cg.service,
    market: createMarket({ coingecko: cg.service, now: () => clock }),
    solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
    trade: {
      coingecko: cg.service,
      jupiter: jup.service,
      chain: {
        getMint: async () => mintInfo,
        getHolderKinds: async () => {
          if (kinds.includes('down')) throw new Error('rpc');
          return kinds as HolderKind[];
        },
        getBalances: async () => ({ sol: null, usdc: null, skr: null }),
        getLanding: async () => 'pending',
        getLookupTables: async () => ({}),
        sendTransaction: async () => 'unknown',
        getFailure: async () => null,
      },
    },
    jwtSecret: SECRET,
    now: () => clock,
  });
  viewer = await seedViewer(db, nowSec());
});

/** Asks as someone who may see the map, unless the headers say who asks. */
const get = async (query = '', mint = BONK, headers: Record<string, string> = {}) => {
  if (!('authorization' in headers) && !('anon' in headers)) {
    headers = { ...headers, ...(await viewerHeaders(db, viewer, SECRET, Math.floor(clock / 1000))) };
  }
  const { anon: _anon, ...sent } = headers;
  const res = await app.request(`/v1/token/${mint}${query}`, { headers: sent });
  const text = await res.text();
  return { status: res.status, text, body: JSON.parse(text) };
};
const check = (body: any, id: string) => body.safety.checks.find((c: any) => c.id === id);
const callsTo = (part: string) => cg.calls.filter((u) => u.pathname.includes(part)).length;
async function people(count: number, cell: string, ago = HOUR) {
  const wallets: string[] = [];
  for (let i = 0; i < count; i++) {
    const wallet = await seedUser(db, { seenAt: nowSec() - 60, cell });
    await seedBuy(db, wallet, BONK, nowSec() - ago);
    wallets.push(wallet);
  }
  return wallets;
}

describe('GET /v1/token/:mint', () => {
  it('returns the whole bundle', async () => {
    const res = await get();
    const hour = Math.floor(nowSec() / HOUR) * HOUR;
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      token: {
        mint: BONK,
        symbol: 'BONK',
        name: 'Bonk',
        image: 'https://img.test/bonk.png',
        decimals: 5,
        price: 0.0000019,
        change24h: 2.36,
      },
      chart: [
        { t: hour - 2 * HOUR, p: 8 },
        { t: hour - HOUR, p: 9 },
        { t: hour, p: 10 },
      ],
      local: { buyers: null, trend: null, area: 'all' },
      crowd: null,
      safety: { verdict: 'healthy', checks: expect.any(Array), someUnavailable: false },
      pool: {
        address: 'poolB',
        dex: 'Orca',
        url: 'https://www.geckoterminal.com/solana/pools/poolB?utm_source=thermal&utm_medium=referral',
      },
      updatedAt: nowSec(),
      stale: false,
    });
    expect(res.body.safety.checks).toHaveLength(11);
    expect(check(res.body, 'liquidity')).toEqual({
      id: 'liquidity',
      level: 'ok',
      text: '$900k available to trade',
      label: 'Money to trade with',
      value: '$900k',
      why: null,
    });
    // Since the first pool, not the current main one.
    expect(check(res.body, 'pool_age').text).toBe('Started trading 3 years ago');
    expect(cg.calls.find((u) => u.pathname.endsWith('/ohlcv/hour'))!.searchParams.get('token')).toBe(BONK);
  });

  it('answers 404 for an unknown token with a single call, and 400 for a bad one', async () => {
    const unknown = createWallet().address;
    const res = await get('', unknown);
    expect([res.status, res.body.error.code]).toEqual([404, 'TOKEN_NOT_FOUND']);
    await get('', unknown);
    expect(cg.calls).toHaveLength(1);
    for (const bad of ['nope', `${BONK}x`, '..%2Fkey']) expect((await get('', bad)).status, bad).toBe(400);
    for (const q of ['?window=2h', '?cell=nope', `?cell=${cellToParent(HOME, 6)}`]) expect((await get(q)).status, q).toBe(400);
  });

  it('leaves out parts that fail, and never calls an unchecked token healthy', async () => {
    cg.state.fail = (u) => (/(info|top_holders|trades|ohlcv\/hour|multi.*|token_price.*)$/.test(u.pathname) ? 500 : undefined);
    mintInfo = null;
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      // From the token page instead.
      token: { symbol: 'Bonk', price: 0.0000018, change24h: null },
      chart: null,
      safety: { verdict: 'careful', someUnavailable: true },
      pool: { address: 'poolB' },
      stale: false,
    });
    expect(body.safety.checks.map((c: any) => c.id)).toEqual(['liquidity', 'pool_age', 'liquidity_pull']);
  });

  it('answers with nulls when CoinGecko is down, and pauses between attempts', async () => {
    cg.state.fail = () => 500;
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      token: { mint: BONK, symbol: null, price: null, decimals: null },
      chart: null,
      pool: null,
      safety: { verdict: 'careful', someUnavailable: true },
    });
    const calls = callsTo('/info');
    await get();
    expect(callsTo('/info')).toBe(calls);
    clock += 10_000;
    cg.state.fail = () => undefined;
    expect((await get()).body.token.symbol).toBe('BONK');
  });

  it('serves the last copy, marked stale, for a limited time', async () => {
    const good = (await get()).body;
    cg.state.fail = () => 429;
    clock += 10 * 60_000;
    const old = (await get()).body;
    expect(old).toMatchObject({
      stale: true,
      updatedAt: good.updatedAt,
      pool: good.pool,
      chart: good.chart,
      // The price comes from the older token page, and there is no older change to show.
      token: { price: 0.0000018, change24h: null, decimals: 5 },
    });
    expect(old.safety.verdict).toBe('healthy');
    clock += 10 * 60_000;
    expect((await get()).body).toMatchObject({ token: { price: null }, pool: null, chart: null });
  });

  it('asks each part again only after its own time', async () => {
    await get();
    expect(cg.calls).toHaveLength(9);
    await get();
    expect(cg.calls).toHaveLength(9);
    // After a minute: the token page and the price.
    clock += 60_000;
    await get();
    expect(cg.calls).toHaveLength(11);
    clock += 4 * 60_000;
    await get();
    expect(callsTo('/ohlcv/')).toBe(2);
    expect([callsTo('/info'), callsTo(`/tokens/${BONK}/pools`), callsTo('/trades')]).toEqual([1, 1, 1]);
  });

  it('is not fooled by liquidity that is all on the scam side', async () => {
    const fake = { base_token_liquidity_usd: '1803776429', quote_token_liquidity_usd: '20621' };
    route(`/tokens/${BONK}`, tokenData([pool('fake', 1_803_797_050, fake), pool('poolB', 60_000)]));
    expect((await get()).body.pool.address).toBe('poolB');
    route(`/tokens/${BONK}`, tokenData([pool('fake', 1_803_797_050, fake)]));
    clock += 60_000;
    const { body } = await get();
    expect(check(body, 'liquidity')).toMatchObject({ level: 'risk', text: 'Only $41k available to trade' });
    expect(body.safety.verdict).toBe('red');
    expect([poolDepth(100, 20, 80), poolDepth(100, 5, 95), poolDepth(100, null, 95), poolDepth(null, 1, 1)]).toEqual([100, 10, 100, null]);
  });

  it('reads the authorities from the chain when CoinGecko has none', async () => {
    route(`/tokens/${BONK}/info`, tokenInfo({ mint_authority: null, freeze_authority: null }));
    mintInfo = { decimals: 5, mintAuthority: createWallet().address, freezeAuthority: createWallet().address, powers: powersOf() };
    const { body } = await get();
    expect([check(body, 'mint_authority').level, check(body, 'freeze_authority').level]).toEqual(['warn', 'risk']);
    expect(body.safety.verdict).toBe('red');
  });

  it('counts ordinary wallets, names vaults, and leaves pools out', async () => {
    route(`/tokens/${BONK}/top_holders`, topHolders('6', { 0: { percentage: '40' }, 1: { percentage: '9', label: 'LP' } }));
    kinds = HOLDERS.map((_, i) => (i === 0 ? 'vault' : i === 2 ? 'pool' : 'wallet'));
    expect(check((await get()).body, 'top_holders')).toMatchObject({
      level: 'warn',
      text: 'The biggest wallets hold 42%. Another 40% sits in staking, locked or team vaults',
    });
  });

  it('skips the holder check when a share or the chain cannot be read, and is then never healthy', async () => {
    route(`/tokens/${BONK}/top_holders`, topHolders('2', { 3: { percentage: null } }));
    const gap = (await get()).body;
    expect([check(gap, 'top_holders'), gap.safety.verdict]).toEqual([undefined, 'careful']);
    route(`/tokens/${BONK}/top_holders`, topHolders('2'));
    kinds = ['down'];
    clock += HOUR * 1000;
    expect(check((await get()).body, 'top_holders')).toBeUndefined();
  });

  it('tries a sale: asks for a price only, and remembers it', async () => {
    const { body } = await get();
    expect(check(body, 'honeypot').level).toBe('ok');
    const [quote] = jup.orders();
    expect(quote!.url.searchParams.has('taker')).toBe(false);
    // $10 of a $0.0000018 token with 5 decimals.
    expect(Number(quote!.url.searchParams.get('amount')) / 1e5).toBeCloseTo(10 / 0.0000018, -1);
    await get();
    expect(jup.calls).toHaveLength(1);
  });

  it('says so when a sale loses money, has no buyer, or the token can be taken back', async () => {
    route(`/tokens/${BONK}/info`, tokenInfo({ is_honeypot: 'unknown' }));
    const next = async () => {
      clock += 15 * 60_000;
      return check((await get()).body, 'honeypot');
    };
    jup.state.order = { inUsdValue: 10, outUsdValue: 4 };
    expect(await next()).toMatchObject({ level: 'risk', text: 'Selling loses a lot: $10 would get you only about $4 back' });
    jup.state.orderReply = { status: 400, body: { errorCode: 5 } };
    expect((await next()).level).toBe('warn');
    jup.state.orderReply = { status: 500, body: {} };
    expect(await next()).toBeUndefined();
    mintInfo = { ...mintInfo!, powers: { ...powersOf(), canTakeBack: true } };
    expect((await next()).level).toBe('risk');
  });

  it('leaves most of the Jupiter limit to buyers', async () => {
    for (let i = 0; i < 20; i++) {
      const mint = createWallet().address;
      route(`/tokens/${mint}`, tokenData([pool('poolB', 900_000)]));
      jup.state.prices[mint] = { usd: 0.0000018, decimals: 5 };
      await get('', mint);
    }
    expect(jup.calls).toHaveLength(15);
  });

  it('reports pulled liquidity', async () => {
    route('/pools/poolB/liquidity_events', { data: [removal(1_000_000, HOUR)], meta: { next_cursor: null } });
    expect(check((await get()).body, 'liquidity_pull').level).toBe('risk');
    const url = cg.calls.find((u) => u.pathname.endsWith('/liquidity_events'))!;
    expect(Object.fromEntries(url.searchParams)).toEqual({
      kind: 'remove',
      volume_in_usd_greater_than: '180000',
      per_page: '50',
    });
    // More removals than fit on the page: skip the check instead of calling it fine.
    route('/pools/poolB/liquidity_events', { data: [removal(1000, HOUR)], meta: { next_cursor: 'more' } });
    clock += 15 * 60_000;
    expect(check((await get()).body, 'liquidity_pull')).toBeUndefined();
  });

  it('does not keep asking for events an exchange does not have', async () => {
    cg.state.fail = (u) => (u.pathname.endsWith('/liquidity_events') ? 400 : undefined);
    expect(check((await get()).body, 'liquidity_pull')).toBeUndefined();
    clock += 60 * 60_000;
    await get();
    expect(callsTo('/liquidity_events')).toBe(1);
  });

  it('shows local buyers only in groups of three or more', async () => {
    await people(2, HOME);
    for (const q of [`?cell=${HOME}`, '', `?cell=${HOME}&window=7d`]) {
      expect((await get(q)).body.local.buyers, q).toBeNull();
    }
    await people(1, HOME);
    clock += 60_000;
    expect((await get(`?cell=${HOME}`)).body.local).toEqual({ buyers: 3, trend: null, area: 'near' });
    expect((await get()).body.local).toEqual({ buyers: 3, trend: null, area: 'all' });
    expect((await get(`?cell=${FAR}`)).body.local).toEqual({ buyers: null, trend: null, area: 'near' });
    // A fourth person next door must not show up as a difference.
    await people(1, NEXT);
    clock += 60_000;
    for (const cell of gridDisk(HOME, 1)) expect((await get(`?cell=${cell}`)).body.local.buyers).toBe(3);
    expect((await get()).body.local.buyers).toBe(3);
  });

  it('agrees with the heat list, trend included', async () => {
    await people(7, HOME, HOUR);
    const heat = await (await app.request(`/v1/heat?scope=near&cell=${HOME}`, { headers: await viewerHeaders(db, viewer, SECRET, Math.floor(clock / 1000)) })).json() as any;
    const { local } = (await get(`?cell=${HOME}`)).body;
    expect(local).toEqual({ buyers: heat.hot[0].buyers, trend: heat.hot[0].trend, area: heat.area });
    expect(local).toEqual({ buyers: 7, trend: 'Heating up', area: 'near' });
    expect((await get(`?cell=${HOME}&window=1h`)).body.local.buyers).toBeNull();
  });

  it('shares the read limit with the heat routes', async () => {
    const ip = { 'x-real-ip': '1.2.3.4', anon: '1' };
    for (let i = 0; i < 30; i++) {
      expect((await get('', BONK, ip)).status).toBe(200);
      expect((await app.request('/v1/heat?scope=all', { headers: ip })).status).toBe(200);
    }
    expect((await get('', BONK, ip)).status).toBe(429);
    const token = await signSession(SECRET, createWallet().address, 'seeker', Math.floor(Date.now() / 1000));
    expect((await get('', BONK, { ...ip, authorization: `Bearer ${token}` })).status).toBe(200);
  });

  it('never returns or logs a wallet address or a key', async () => {
    const wallets = await people(4, HOME);
    const { text } = await get(`?cell=${HOME}`);
    for (const wallet of wallets) {
      expect(text).not.toContain(wallet);
      expect(log.text()).not.toContain(wallet);
    }
    expect(text + log.text()).not.toContain('test-key-value');
  });
});
