import { cluesToText, findClues, WSOL_MINT } from '@thermal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { signSession } from '../src/lib/session.js';
import { createCoins } from '../src/services/coins.js';
import { createMarket } from '../src/services/market.js';
import { fakeCoinGecko } from './helpers/coingecko.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { clearAll, seedSampled, seedUser } from './helpers/seed.js';

const SECRET = 'unit-test-session-secret-0123456789';
const HOUR = 3600;
const DAY = 24 * HOUR;
const HOME = '87608b0a1ffffff';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const FAKE = '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr';
const POOL = '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

let db: Db;
let clock: number;
let cg: ReturnType<typeof fakeCoinGecko>;
let log: ReturnType<typeof captureLogger>;
let pages: Map<string, () => Response>;
let opened: ReturnType<typeof vi.fn>;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  ({ db } = await createTestDb());
  await migrate(db);
});
afterAll(() => db.close());
beforeEach(async () => {
  await clearAll(db);
  clock = Date.parse('2026-12-12T10:00:00Z');
  log = captureLogger();
  cg = fakeCoinGecko(log.logger);
  cg.tokens.set(BONK, { name: 'Bonk', symbol: 'Bonk', image: 'https://img.test/b.png', price: '0.5', change: '2' });
  cg.tokens.set(JUP, { name: 'Jupiter', symbol: 'JUP', image: 'https://img.test/j.png', price: '2', change: '2' });
  cg.tokens.set(FAKE, { name: 'Bonk 2', symbol: 'BONK', image: 'https://img.test/f.png', price: '0.1', change: '9' });
  pages = new Map();
  opened = vi.fn(async (url: string) => [...pages].find(([start]) => url.startsWith(start))?.[1]() ?? new Response('', { status: 404 }));
  const unused = async () => {
    throw new Error('not used');
  };
  app = createApp({
    db,
    logger: log.logger,
    coingecko: cg.service,
    market: createMarket({ coingecko: cg.service, now: () => clock }),
    solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
    trade: {
      coingecko: cg.service,
      chain: { getMint: unused, getHolderKinds: unused, getBalances: unused, getLanding: unused } as never,
      jupiter: { quote: unused, order: unused, execute: unused } as never,
    },
    jwtSecret: SECRET,
    now: () => clock,
    fetch: opened as never,
  });
});

const T = () => Math.floor(clock / 1000);
let n = 0;
/** One sampled Seeker owner: bought `amount` JUP-like tokens, and perhaps sold some or moved them away. */
async function owner(mint: string, o: { bought?: number; ago?: number; sold?: number; soldAgo?: number; left?: number; price?: number } = {}) {
  const { bought = 100, ago = 3 * DAY, sold = 0, soldAgo = HOUR, left = bought - sold, price = 1 } = o;
  const wallet = await seedSampled(db, T());
  if (bought) {
    await db.query('INSERT INTO pulse_trades (tx_hash, wallet, token_mint, volume_usd, amount, block_ts) VALUES ($1,$2,$3,$4,$5,$6)', [
      `b${n++}`, wallet, mint, bought * price, bought, T() - ago,
    ]);
    await db.query('INSERT INTO holdings (wallet, token_mint, amount, checked_at) VALUES ($1,$2,$3,$4)', [wallet, mint, left, T() - 60]);
  }
  if (sold) {
    await db.query('INSERT INTO pulse_sells (tx_hash, wallet, token_mint, volume_usd, amount, block_ts) VALUES ($1,$2,$3,$4,$5,$6)', [
      `s${n++}`, wallet, mint, sold * price, sold, T() - soldAgo,
    ]);
  }
  return wallet;
}
const times = async <X>(count: number, make: () => Promise<X>) => {
  for (let i = 0; i < count; i++) await make();
};
const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const res = await app.request(path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: JSON.parse(text) };
};
const ask = async (text: string) => (await call('POST', '/v1/ask', { text })).body;
const mints = (answer: any) => answer.coins.map((c: any) => c.mint);

describe('what the crowd did', () => {
  it('counts buyers, who still has it, and real sales of today', async () => {
    await times(4, () => owner(JUP, { ago: HOUR, price: 2 }));
    await times(3, () => owner(JUP, { sold: 100, price: 1 }));
    const { coins } = await ask(JUP);
    expect(coins[0].crowd).toEqual({
      source: 'seeker-sample',
      size: 7,
      buyers: 7,
      holding: 4,
      boughtToday: 4,
      soldToday: 3,
      paid: 1.57,
    });
  });

  it('does not take staking or moving for selling', async () => {
    await times(5, () => owner(JUP, { left: 0 }));
    expect((await ask(JUP)).coins[0].crowd).toMatchObject({ buyers: 5, holding: 5, soldToday: null });
  });

  it('never says 0, 1 or 2, and not who', async () => {
    const wallets = [await owner(JUP), await owner(JUP, { sold: 100 }), await owner(BONK)];
    const answer = await call('POST', '/v1/ask', { text: JUP });
    expect(answer.body.coins[0].crowd).toMatchObject({ buyers: null, holding: null, boughtToday: null, soldToday: null, paid: null });
    for (const w of wallets) expect(answer.text + log.text()).not.toContain(w);
  });

  it('lets people on Thermal speak for a token once enough of them bought it, and never adds the two up', async () => {
    await times(5, () => owner(JUP));
    for (let i = 0; i < 3; i++) {
      const wallet = await seedUser(db, { seenAt: T() - 60, cell: HOME });
      await db.query('INSERT INTO trades (tx_hash, wallet, token_mint, volume_usd, amount, block_ts) VALUES ($1,$2,$3,10,10,$4)', [`u${i}`, wallet, JUP, T() - HOUR]);
    }
    expect((await ask(JUP)).coins[0].crowd).toMatchObject({ source: 'community', size: 3, buyers: 3 });
  });
});

describe('GET /v1/crowd', () => {
  it('says where people are going and what they are leaving', async () => {
    await times(5, () => owner(BONK, { ago: HOUR }));
    await times(4, () => owner(JUP, { sold: 100 }));
    await times(3, () => owner(USDC, { ago: HOUR }));
    const { body } = await call('GET', '/v1/crowd');
    expect(body).toMatchObject({ source: 'seeker-sample', size: 12 });
    expect(body.arriving.map((t: any) => [t.symbol, t.boughtToday, t.soldToday])).toEqual([['Bonk', 5, null]]);
    expect(body.leaving.map((t: any) => [t.symbol, t.boughtToday, t.soldToday])).toEqual([['JUP', null, 4]]);
  });
});

describe('POST /v1/ask', () => {
  const pool = (address: string, base: string, volume = '1', symbol = 'x', quote = USDC) => ({
    data: { attributes: { address, volume_usd: { h24: volume } }, relationships: { base_token: { data: { id: `solana_${base}` } }, quote_token: { data: { id: `solana_${quote}` } } } },
    included: { id: `solana_${base}`, attributes: { address: base, symbol } },
  });

  it('finds tokens, the token of a pool, and leaves out wallets and dollars', async () => {
    const p = pool(POOL, BONK);
    cg.state.routes.set(`/pools/multi/${POOL}%2C${WSOL_MINT.slice(0, -1)}3`, { data: [p.data], included: [p.included] });
    expect(mints(await ask(`${JUP} https://www.geckoterminal.com/solana/pools/${POOL} ${USDC} ${WSOL_MINT.slice(0, -1)}3`))).toEqual([JUP, BONK]);
  });

  it('takes the coin when a pool has the money on the other side', async () => {
    const p = pool(POOL, USDC, '1', 'USDC', BONK);
    cg.state.routes.set(`/pools/multi/${POOL}`, { data: [p.data], included: [] });
    expect(mints(await ask(POOL))).toEqual([BONK]);
  });

  it('opens a post on X and follows its short links without opening where they lead', async () => {
    pages.set('https://publish.x.com/oembed', () =>
      Response.json({ html: '<blockquote><p>Huge &amp; early <a href="https://t.co/AbCd123">pump.fun/coin/Dez…</a></p></blockquote>' }),
    );
    pages.set('https://t.co/AbCd123', () => new Response(null, { status: 301, headers: { location: `https://pump.fun/coin/${BONK}` } }));
    const answer = await ask('https://x.com/some_one/status/123?s=46');
    expect([mints(answer), answer.readPost, answer.byName]).toEqual([[BONK], true, false]);
    expect(opened.mock.calls.map(([url]) => url)).toEqual([
      `https://publish.x.com/oembed?omit_script=1&url=${encodeURIComponent('https://x.com/some_one/status/123')}`,
      'https://t.co/AbCd123',
    ]);
  });

  it('reads public Telegram posts, and only the message', async () => {
    pages.set('https://t.me/chan/5?embed=1', () => new Response(`<a href="/${FAKE}">x</a><div class="tgme_widget_message_text js">CA ${BONK}</div>`));
    expect(mints(await ask('https://t.me/chan/5'))).toEqual([BONK]);
  });

  it('asks DexScreener about its own small-letter links', async () => {
    pages.set('https://api.dexscreener.com/latest/dex/pairs/solana/', () => Response.json({ pairs: [{ baseToken: { address: BONK } }] }));
    expect(mints(await ask(`https://dexscreener.com/solana/${POOL.toLowerCase()}`))).toEqual([BONK]);
  });

  it('puts the coin real people bought before copies with made-up trading', async () => {
    const real = pool('p1', BONK, '58000', 'Bonk');
    const copy = pool('p2', FAKE, '99000000', 'BONK');
    const other = pool('p3', JUP, '999999', 'JUP');
    cg.state.routes.set('/search/pools', { data: [copy.data, other.data, real.data], included: [copy.included, other.included, real.included] });
    const answer = await ask('$bonk to the moon');
    // Nobody to ask yet: the more traded one, with a warning.
    expect([mints(answer), answer.byName, answer.coins[0].sameName]).toEqual([[FAKE, BONK], true, 2]);
    // A page on CoinGecko counts for more than trading.
    Object.assign(real.included.attributes, { coingecko_coin_id: 'bonk' });
    const listed = await ask('$BONK?');
    expect(listed.coins.map((c: any) => [c.mint, c.listed])).toEqual([[BONK, true], [FAKE, false]]);
    // And real people for more than both.
    await times(3, () => owner(FAKE));
    clock += 61_000;
    expect(mints(await ask('$BONK now'))).toEqual([FAKE, BONK]);
    // With an address in the text, the name is not needed.
    expect((await ask(`$BONK ${JUP}`)).byName).toBe(false);
  });

  it('never opens any other site, whatever is shared', async () => {
    for (const text of [
      'https://evil.test/x',
      'http://169.254.169.254/latest/meta-data',
      'https://x.com.evil.test/a/status/1',
      'https://t.me/../../etc/passwd',
      'https://x.com/a/status/1/../../../evil',
      'file:///etc/passwd',
      'https://t.co/a?x=https://evil.test',
    ]) await ask(text);
    for (const [url] of opened.mock.calls) expect(String(url)).toMatch(/^https:\/\/(publish\.x\.com\/oembed\?|t\.co\/\w+$|t\.me\/\w+\/\d+\?embed=1$)/);
  });

  it('survives pages that fail, lie or are huge', async () => {
    pages.set('https://publish.x.com', () => new Response('not json'));
    expect((await ask('https://x.com/a/status/1')).coins).toEqual([]);
    pages.set('https://publish.x.com', () => new Response('x', { headers: { 'content-length': '99999999' } }));
    expect((await ask('https://x.com/a/status/2')).coins).toEqual([]);
    expect((await ask('hello there')).coins).toEqual([]);
  });

  it('refuses bad input, limits questions, and keeps them out of the log', async () => {
    for (const body of [{}, { text: '' }, { text: 'a'.repeat(2001) }, { text: 'a', more: 1 }]) {
      expect((await call('POST', '/v1/ask', body)).status).toBe(400);
    }
    await ask(`private words ${JUP}`);
    expect(log.text()).not.toMatch(/private|JUPyiw/);
    let last = 0;
    for (let i = 0; i < 20; i++) last = (await call('POST', '/v1/ask', { text: 'x' })).status;
    expect(last).toBe(429);
  });
});

describe('GET /v1/me/coins', () => {
  const setup = async (balances: [string, number, number | null][], stats: [string, string][] = []) => {
    const wallet = await seedUser(db, { seenAt: T() });
    cg.state.routes.set('/balances', { data: { attributes: { balances: balances.map(([address, balance, v]) => ({ address, balance: String(balance), value_usd: v === null ? null : String(v) })) } } });
    cg.state.routes.set('/pnl', { data: { attributes: { token_stats: stats.map(([address, p]) => ({ address, average_buy_price_usd: p })) } } });
    const auth = { authorization: `Bearer ${await signSession(SECRET, wallet, 'seeker', T())}` };
    return { wallet, get: () => call('GET', '/v1/me/coins', undefined, auth) };
  };

  it('lists own coins, SOL and dollars too, with what they cost and what the crowd does', async () => {
    cg.tokens.set(USDC, { name: 'USD Coin', symbol: 'USDC', image: 'https://img.test/u.png', price: '1', change: '0' });
    cg.tokens.set(WSOL_MINT, { name: 'Wrapped SOL', symbol: 'WSOL', image: 'https://img.test/s.png', price: '58', change: '1' });
    await times(4, () => owner(JUP, { sold: 100 }));
    await times(4, () => owner(USDC, { sold: 100 }));
    const { get } = await setup([[BONK, 10, 5], [JUP, 50, 100], [USDC, 500, 500], [FAKE, 3, 0.3], [WSOL_MINT, 1, 58]], [[JUP, '1.25'], [BONK, '0']]);
    const { body, headers } = await get();
    expect(body.coins.map((c: any) => [c.symbol, c.valueUsd, c.paid, c.crowd?.soldToday ?? null])).toEqual([
      ['USDC', 500, null, null],
      ['JUP', 100, 1.25, 4],
      ['SOL', 58, null, null],
      ['Bonk', 5, null, null],
    ]);
    // Paying money tells nothing about the crowd.
    expect(body.coins[0].crowd).toBeNull();
    expect(headers.get('cache-control')).toBe('no-store');
  });

  it('works without profit data, asks CoinGecko once in five minutes, and stores nothing', async () => {
    const { wallet, get } = await setup([[JUP, 50, 100]]);
    cg.state.fail = (url) => (url.pathname.endsWith('/pnl') ? 500 : undefined);
    expect((await get()).body.coins[0]).toMatchObject({ mint: JUP, paid: null });
    const calls = cg.calls.filter((u) => u.pathname.endsWith('/balances')).length;
    await get();
    expect(cg.calls.filter((u) => u.pathname.endsWith('/balances'))).toHaveLength(calls);
    expect(await db.query('SELECT 1 FROM holdings WHERE wallet = $1', [wallet])).toEqual([]);
    expect(log.text()).not.toContain(wallet);
  });

  it('shows a coin bought for $1 that arrived a few cents under', async () => {
    const { get } = await setup([[JUP, 0.48, 0.96], [BONK, 1, 0.5]]);
    expect((await get()).body.coins.map((c: any) => c.mint)).toEqual([JUP]);
  });

  it('asks again soon when there was nothing to show', async () => {
    const { get } = await setup([]);
    expect((await get()).body.coins).toEqual([]);
    cg.state.routes.set('/balances', { data: { attributes: { balances: [{ address: JUP, balance: '1', value_usd: '2' }] } } });
    clock += 10_000;
    expect((await get()).body.coins).toEqual([]);
    clock += 25_000;
    expect((await get()).body.coins.map((c: any) => c.mint)).toEqual([JUP]);
  });

  it('reads the coins afresh after a buy, and keeps asking for a while', async () => {
    const wallet = await seedUser(db, { seenAt: T() });
    const balances = (list: [string, number][]) =>
      cg.state.routes.set('/balances', { data: { attributes: { balances: list.map(([address, v]) => ({ address, balance: '1', value_usd: String(v) })) } } });
    const coins = createCoins({ db, coingecko: cg.service, market: createMarket({ coingecko: cg.service, now: () => clock }), heat: { crowd: async () => null }, now: () => clock });
    const listed = async () => (await coins.list(wallet)).map((c) => c.mint);
    balances([[JUP, 5]]);
    expect(await listed()).toEqual([JUP]);
    balances([[JUP, 5], [BONK, 2]]);
    clock += 60_000;
    expect(await listed()).toEqual([JUP]);
    coins.bought(wallet);
    expect(await listed()).toEqual([JUP, BONK]);
    // CoinGecko can be a moment behind after a buy, so it is asked again soon.
    balances([[JUP, 5], [BONK, 3]]);
    clock += 35_000;
    expect((await coins.list(wallet)).map((c) => c.valueUsd)).toEqual([5, 3]);
    // Later, the usual five minutes.
    clock += 20 * 60_000;
    await coins.list(wallet);
    balances([[JUP, 9]]);
    clock += 60_000;
    expect(await listed()).toEqual([JUP, BONK]);
  });

  it('counts SOL once, wrapped or not, and reads it from Solana when CoinGecko leaves it out', async () => {
    cg.tokens.set(WSOL_MINT, { name: 'Wrapped SOL', symbol: 'WSOL', image: 'https://img.test/s.png', price: '50', change: '1' });
    const wallet = await seedUser(db, { seenAt: T() });
    const balances = (list: [string, number][]) =>
      cg.state.routes.set('/balances', { data: { attributes: { balances: list.map(([address, v]) => ({ address, balance: '1', value_usd: String(v) })) } } });
    let lamports: bigint | null = 41_000_000n;
    const chain = { getBalances: async () => ({ sol: lamports, usdc: null, skr: null }) };
    const coins = createCoins({ db, coingecko: cg.service, market: createMarket({ coingecko: cg.service, now: () => clock }), heat: { crowd: async () => null }, chain, now: () => clock });
    const rows = async () => (await coins.list(wallet)).map((c) => [c.symbol, c.mint, Math.round(c.valueUsd * 100) / 100]);
    balances([['11111111111111111111111111111111', 2], [WSOL_MINT, 1.5], [JUP, 3]]);
    expect(await rows()).toEqual([['SOL', WSOL_MINT, 3.5], ['JUP', JUP, 3]]);
    // CoinGecko without SOL: Solana says 0.041 SOL, at $50.
    balances([[JUP, 3]]);
    clock += 6 * 60_000;
    expect(await rows()).toEqual([['JUP', JUP, 3], ['SOL', WSOL_MINT, 2.05]]);
    // Dust and an unreadable balance leave SOL out, and nothing breaks.
    lamports = 1_000_000n;
    clock += 6 * 60_000;
    expect(await rows()).toEqual([['JUP', JUP, 3]]);
    balances([]);
    lamports = null;
    clock += 6 * 60_000;
    expect(await rows()).toEqual([]);
  });

  it('is only for the person themselves, and says so when CoinGecko fails', async () => {
    expect((await call('GET', '/v1/me/coins')).status).toBe(401);
    const { get } = await setup([]);
    expect((await get()).body.coins).toEqual([]);
    clock += 6 * 60_000;
    cg.state.fail = () => 500;
    expect((await get()).body.error.code).toBe('UPSTREAM_ERROR');
  });
});

it('the phone and the server read clues the same way', () => {
  const text = `gm https://x.com/a/status/1 ${BONK}`;
  expect(findClues(cluesToText(findClues(text)))).toEqual(findClues(text));
});
