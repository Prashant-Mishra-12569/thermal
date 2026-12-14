import { SKR_MINT, USDC_MINT } from '@thermal/shared';
import { latLngToCell } from 'h3-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import { countSample, takeCredit } from '../src/db/pulse.js';
import type { Db } from '../src/db/types.js';
import { deleteUser, upsertUser } from '../src/db/users.js';
import { createPulse, SAMPLE_SIZE, type PulseDeps } from '../src/jobs/pulse.js';
import { deleteOldData } from '../src/jobs/retention.js';
import { optOutId } from '../src/lib/optout.js';
import { signSession } from '../src/lib/session.js';
import { createMarket } from '../src/services/market.js';
import { fakeCoinGecko, type FakeRow } from './helpers/coingecko.js';
import { fakeHelius } from './helpers/helius.js';
import { captureLogger } from './helpers/log.js';
import { brokenDb, createTestDb } from './helpers/pglite.js';
import { clearAll, seedBuy, seedSampled, seedUser, seedViewer, viewerHeaders } from './helpers/seed.js';
import { createWallet } from './helpers/wallet.js';

const SECRET = 'unit-test-session-secret-0123456789';
const MIN = 60;
const HOUR = 3600;
const DAY = 86_400;
const HOME = latLngToCell(19.07, 72.87, 7);
/** Valid addresses, so market details are asked for them too. */
const MINTS = Array.from({ length: 6 }, () => createWallet().address);
const [A, B, C] = MINTS as [string, string, string];

let db: Db;
let clock: number;
let log: ReturnType<typeof captureLogger>;
let cg: ReturnType<typeof fakeCoinGecko>;
let helius: ReturnType<typeof fakeHelius>;

beforeAll(async () => {
  ({ db } = await createTestDb());
  await migrate(db);
});
afterAll(() => db.close());
beforeEach(async () => {
  await clearAll(db);
  clock = Date.parse('2026-12-12T10:00:30Z');
  log = captureLogger();
  cg = fakeCoinGecko(log.logger);
  helius = fakeHelius();
});

const nowSec = () => Math.floor(clock / 1000);
const later = (sec: number) => (clock += sec * 1000);
const make = (over: Partial<PulseDeps> = {}) =>
  createPulse({ db, coingecko: cg.service, holders: helius.service, logger: log.logger, secret: SECRET, now: () => clock, ...over });

let tx = 0;
const buy = (to: string, ago: number, over: Partial<FakeRow> = {}): FakeRow => ({ tx: `tx${tx++}`, ts: nowSec() - ago, to, ...over });
/** A Seeker owner who was active an hour ago, with these trades. */
function owner(rows: FakeRow[] = [], activeAgo = HOUR): string {
  const wallet = helius.addOwner(nowSec() - activeAgo);
  cg.trades.set(wallet, rows);
  return wallet;
}
const sampled = async () => (await db.query('SELECT wallet FROM pulse_wallets')).map((r) => r.wallet as string).sort();
const stored = async (wallet: string) =>
  (await db.query('SELECT token_mint FROM pulse_trades WHERE wallet = $1 ORDER BY block_ts', [wallet])).map((r) => r.token_mint);

describe('filling the sample', () => {
  it('keeps owners with a buy that counts in the last week, and stores their trades at once', async () => {
    const buyer = owner([buy(A, HOUR), buy(B, 6 * DAY)]);
    owner([]);
    owner([buy(USDC_MINT, HOUR, { from: A })]); // only sold
    owner([buy(A, HOUR, { priceTo: 0.1 })]); // $1
    const quiet = owner([buy(A, 8 * DAY)], 8 * DAY);
    const idle = owner([buy(A, HOUR)], 7 * DAY + HOUR);
    await make({ sampleSize: 1 }).fill();
    expect(await sampled()).toEqual([buyer]);
    expect(await stored(buyer)).toEqual([B, A]);
    // Helius shows these were not active, so no credit is spent on them.
    expect(cg.tradeCalls(quiet)).toHaveLength(0);
    expect(cg.tradeCalls(idle)).toHaveLength(0);
  });

  it('skips wallets that trade more than 25 times a day, and stops reading them early', async () => {
    const trades = (n: number) => Array.from({ length: n }, (_, i) => buy(A, HOUR + i * MIN));
    const person = owner(trades(175));
    const bot = owner(trades(176));
    const bigBot = owner(trades(2000));
    cg.state.pageSize = 100;
    await make({ sampleSize: 1 }).fill();
    expect(await sampled()).toEqual([person]);
    expect(cg.tradeCalls(bot).length).toBeLessThanOrEqual(2);
    expect(cg.tradeCalls(bigBot).length).toBeLessThanOrEqual(2);
  });

  it('stops at the asked size, even with several checks at once', async () => {
    for (let i = 0; i < 20; i++) owner([buy(A, HOUR)]);
    await make({ sampleSize: 6 }).fill();
    expect(await countSample(db)).toBe(6);
    // Nothing to do: no calls at all.
    const calls = [cg.calls.length, helius.calls.length];
    await make({ sampleSize: 6 }).fill();
    expect([cg.calls.length, helius.calls.length]).toEqual(calls);
  });

  it('continues after a restart without starting over', async () => {
    for (let i = 0; i < 10; i++) owner([buy(A, HOUR)]);
    await make({ sampleSize: 4 }).fill();
    const before = await sampled();
    await make({ sampleSize: 8 }).fill();
    const after = await sampled();
    expect(after).toHaveLength(8);
    expect(after).toEqual(expect.arrayContaining(before));
    for (const wallet of before) expect(cg.tradeCalls(wallet)).toHaveLength(1);
  });

  it('replaces wallets whose last buy is over a week old', async () => {
    const old = await seedSampled(db, nowSec(), [A], 7 * DAY + HOUR);
    const fresh = owner([buy(A, HOUR)]);
    await make({ sampleSize: 1 }).fill();
    expect(await sampled()).toEqual([fresh]);
    expect(await stored(old)).toEqual([]);
  });

  it('never picks a Thermal user, a ghost, or someone who deleted their data', async () => {
    const user = owner([buy(A, HOUR)]);
    const ghost = owner([buy(A, HOUR)]);
    const gone = owner([buy(A, HOUR)]);
    const other = owner([buy(A, HOUR)]);
    await seedUser(db, { wallet: user, seenAt: nowSec() });
    await seedUser(db, { wallet: ghost, seenAt: nowSec(), ghost: true });
    await deleteUser(db, gone, optOutId(SECRET, gone));
    await make({ sampleSize: 1 }).fill();
    expect(await sampled()).toEqual([other]);
    for (const wallet of [user, ghost, gone]) expect(cg.tradeCalls(wallet)).toHaveLength(0);
  });

  it('does not add a wallet that signed up while it was being checked', async () => {
    const wallet = owner([buy(A, HOUR)]);
    const other = owner([buy(A, HOUR)]);
    cg.state.beforeReply = async (url) => {
      if (url.pathname.includes(wallet)) await seedUser(db, { wallet, seenAt: nowSec() });
    };
    await make({ sampleSize: 1 }).fill();
    if ((await sampled()).length) expect(await sampled()).toEqual([other]);
    expect(await sampled()).not.toContain(wallet);
  });

  it('stops at once when CoinGecko is rate limited, and goes on at the next run', async () => {
    for (let i = 0; i < 30; i++) owner([buy(A, HOUR)]);
    cg.state.fail = () => 429;
    await make({ sampleSize: 20 }).fill();
    // At most the checks already under way, each tried three times by the client.
    expect(cg.calls.length).toBeLessThanOrEqual(8 * 3);
    expect(log.text()).toContain('rate limited');
    cg.state.fail = () => undefined;
    await make({ sampleSize: 20 }).fill();
    expect(await countSample(db)).toBe(20);
  });

  it('stops when CoinGecko or Helius is down, without throwing', async () => {
    for (let i = 0; i < 30; i++) owner([buy(A, HOUR)]);
    cg.state.fail = () => 500;
    await make({ sampleSize: 20 }).fill();
    expect(cg.calls.length).toBeLessThanOrEqual(5 + 8);
    helius.state.fail = () => 503;
    await make({ sampleSize: 20 }).fill();
    await make({ db: brokenDb }).fill();
    await make({ db: brokenDb }).read();
    expect(await countSample(db)).toBe(0);
  });

  it('stops when no owners are found', async () => {
    await make().fill();
    expect(helius.calls.length).toBeLessThanOrEqual(3);
    expect(log.text()).toContain('no owners found');
  });

  it('ends soon after stop', async () => {
    for (let i = 0; i < 30; i++) owner([buy(A, HOUR)]);
    const pulse = make({ sampleSize: 20 });
    cg.state.beforeReply = async () => pulse.stop();
    await pulse.fill();
    expect(await countSample(db)).toBe(0);
    expect(cg.calls.length).toBeLessThanOrEqual(8);
  });
});

describe('credits', () => {
  const limits = { max: 3, perDay: 24 };

  it('allows the starting amount, then refills with time, never above the maximum', async () => {
    const take = () => takeCredit(db, 'sample', limits, nowSec());
    const all = async () => {
      let n = 0;
      while (await take()) n++;
      return n;
    };
    expect(await all()).toBe(3);
    later(30 * MIN);
    expect(await all()).toBe(0);
    later(30 * MIN);
    expect(await all()).toBe(1);
    later(DAY);
    expect(await all()).toBe(3);
  });

  it('keeps a separate, lasting count for sampling and reading', async () => {
    while (await takeCredit(db, 'sample', limits, nowSec()));
    expect(await takeCredit(db, 'read', limits, nowSec())).toBe(true);
    expect(await takeCredit(db, 'sample', limits, nowSec())).toBe(false);
  });

  it('spends nothing when there are none left', async () => {
    await db.query(`INSERT INTO pulse_budget (kind, credits, updated_at) VALUES ('sample', 0, $1), ('read', 0, $1)`, [nowSec()]);
    owner([buy(A, HOUR)]);
    await seedSampled(db, nowSec() - 3 * HOUR, [A]);
    await make({ sampleSize: 5 }).fill();
    await make().read();
    expect(cg.calls).toHaveLength(0);
  });

  it('counts further pages too', async () => {
    cg.state.pageSize = 10;
    owner(Array.from({ length: 25 }, (_, i) => buy(A, HOUR + i)));
    await make({ sampleSize: 1 }).fill();
    const [row] = await db.query(`SELECT credits FROM pulse_budget WHERE kind = 'sample'`);
    expect(cg.calls).toHaveLength(3);
    expect(Number(row!.credits)).toBe(SAMPLE_SIZE * 10 - 3);
  });
});

describe('reading the sample', () => {
  const add = async (rows: FakeRow[]) => {
    const wallet = owner(rows);
    await seedSampled(db, nowSec(), [], 0, wallet);
    return wallet;
  };

  it('reads each wallet about every 45 minutes, with an overlap and no duplicates', async () => {
    const rows = [buy(A, HOUR)];
    const wallet = await add(rows);
    const pulse = make();
    await pulse.read();
    expect(cg.calls).toHaveLength(0); // read a minute ago
    later(30 * MIN);
    await pulse.read();
    expect(cg.calls).toHaveLength(0); // not its turn yet
    later(15 * MIN);
    const cursor = nowSec() - 45 * MIN - MIN;
    rows.push(buy(B, 30 * MIN), { tx: 'late', ts: cursor - 10 * MIN, to: C });
    await pulse.read();
    await pulse.read();
    expect(cg.calls).toHaveLength(1);
    expect(await stored(wallet)).toEqual([C, B]);
    expect(Date.parse(`${cg.calls[0]!.searchParams.get('from')}Z`) / 1000).toBe(Math.floor((cursor - 15 * MIN) / MIN) * MIN);
    later(45 * MIN);
    await pulse.read();
    expect(await stored(wallet)).toEqual([C, B]);
  });

  it('spreads the calls: 150 wallets take at most 25 calls per run', async () => {
    for (let i = 0; i < 150; i++) await seedSampled(db, nowSec());
    later(2 * HOUR);
    const pulse = make();
    const perRun: number[] = [];
    for (let i = 0; i < 24; i++) {
      const before = cg.calls.length;
      await pulse.read();
      perRun.push(cg.calls.length - before);
      later(5 * MIN);
    }
    expect(Math.max(...perRun)).toBe(25);
    expect(perRun.slice(0, 6).reduce((a, b) => a + b)).toBe(150);
  });

  it('drops a wallet that starts to trade like a bot', async () => {
    const wallet = await add([]);
    later(2 * HOUR);
    cg.trades.set(wallet, Array.from({ length: 200 }, (_, i) => buy(A, MIN + i * 30)));
    await make().read();
    expect(await sampled()).not.toContain(wallet);
  });

  it('stops at once when rate limited, then catches up', async () => {
    for (let i = 0; i < 48; i++) await add([buy(A, MIN)]);
    later(2 * HOUR);
    const pulse = make();
    cg.state.fail = () => 429;
    await pulse.read();
    expect(cg.calls).toHaveLength(3); // one wallet, tried three times by the client
    cg.state.fail = () => undefined;
    for (let i = 0; i < 30; i++) {
      await pulse.read();
      later(5 * MIN);
    }
    const [row] = await db.query('SELECT count(DISTINCT wallet)::int AS n FROM pulse_trades');
    expect(row!.n).toBe(48);
  });

  it('a wallet that always fails does not hold up the others', async () => {
    const bad = await seedSampled(db, nowSec() - HOUR);
    const good = await add([buy(A, MIN)]);
    cg.state.fail = (url) => (url.pathname.includes(bad) ? 400 : undefined);
    later(2 * HOUR);
    const pulse = make();
    for (let i = 0; i < 4; i++) {
      await pulse.read();
      later(5 * MIN);
    }
    expect(cg.tradeCalls(bad)).toHaveLength(1);
    expect(await stored(good)).toEqual([A]);
  });

  it('old trades are deleted after 8 days', async () => {
    const wallet = await seedSampled(db, nowSec(), [A], 8 * DAY);
    await seedSampled(db, nowSec(), [B], 7 * DAY, wallet);
    await deleteOldData(db, nowSec());
    expect(await stored(wallet)).toEqual([B]);
  });
});

describe('people who use Thermal', () => {
  const signIn = (wallet: string) => upsertUser(db, { wallet, tier: 'seeker', sgtMint: null, skr: false, nowSec: nowSec() });

  it('leave the sample, with their sampled trades, when they sign in', async () => {
    const wallet = await seedSampled(db, nowSec(), [A]);
    const other = await seedSampled(db, nowSec(), [A]);
    await signIn(wallet);
    expect(await sampled()).toEqual([other]);
    expect(await stored(wallet)).toEqual([]);
  });

  it('are not sampled again after deleting their data, and their address is not kept', async () => {
    const wallet = owner([buy(A, HOUR)]);
    await signIn(wallet);
    const app = createApp({
      db,
      logger: log.logger,
      coingecko: cg.service,
      solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
      jwtSecret: SECRET,
      now: () => clock,
    });
    const headers = { authorization: `Bearer ${await signSession(SECRET, wallet, 'seeker', Math.floor(Date.now() / 1000))}` };
    expect((await app.request('/v1/me', { method: 'DELETE', headers })).status).toBe(200);
    helius.state.nextKey = null;
    const other = owner([buy(A, HOUR)]);
    await make({ sampleSize: 1 }).fill();
    expect(await sampled()).toEqual([other]);
    for (const table of ['users', 'pulse_opt_outs', 'pulse_wallets', 'pulse_trades']) {
      expect(JSON.stringify(await db.query(`SELECT * FROM ${table}`)), table).not.toContain(wallet);
    }
  });
});

describe('GET /v1/heat?scope=all', () => {
  let app: ReturnType<typeof createApp>;
  /** Shares their area and opened the map, so the map is open to them. */
  let viewer: string;
  beforeEach(async () => {
    viewer = await seedViewer(db, nowSec());
    app = createApp({
      db,
      logger: log.logger,
      coingecko: cg.service,
      market: createMarket({ coingecko: cg.service, now: () => clock }),
      solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
      jwtSecret: SECRET,
      now: () => clock,
    });
    cg.tokens.set(A, { name: 'Token A', symbol: 'AAA', image: 'https://img.test/a.png', price: '2', change: '1.5' });
  });

  const asViewer = () => viewerHeaders(db, viewer, SECRET, nowSec());
  const get = async (path: string) => (await app.request(path, { headers: await asViewer() })).json() as Promise<any>;
  const all = (window = '24h') => get(`/v1/heat?scope=all&window=${window}`);
  const near = () => get(`/v1/heat?scope=near&cell=${HOME}`);
  const sample = async (count: number, mints: string[], ago = HOUR) => {
    for (let i = 0; i < count; i++) await seedSampled(db, nowSec(), mints, ago);
  };
  /** Checked-in Thermal users. */
  const people = async (count: number, mints: string[]) => {
    for (let i = 0; i < count; i++) {
      const wallet = await seedUser(db, { seenAt: nowSec() - 60, cell: HOME });
      for (const mint of mints) await seedBuy(db, wallet, mint, nowSec() - HOUR);
    }
  };
  const list = (body: any) => body.hot.map((t: any) => [t.mint, t.buyers]);

  it('shows the sample, says so, and gives no place and no number of people', async () => {
    await sample(3, [A]);
    await sample(2, [B]);
    expect(await all()).toEqual({
      source: 'seeker-sample',
      sampleSize: 5,
      cells: [],
      hot: [
        { mint: A, symbol: 'AAA', name: 'Token A', image: 'https://img.test/a.png', price: 2, change24h: 1.5, buyers: 3, holding: null, trend: null },
      ],
      people: null,
      area: 'all',
      updatedAt: nowSec() - 60,
    });
  });

  it('never shows a token with 2 buyers, or repeat buys as more buyers', async () => {
    const [x] = [await seedSampled(db, nowSec(), [A, A, A])];
    await seedSampled(db, nowSec(), [A], HOUR, x);
    await seedSampled(db, nowSec(), [A]);
    expect(await all()).toMatchObject({ source: 'community', hot: [], people: null });
  });

  it('uses the asked window', async () => {
    await sample(3, [A], 30 * MIN);
    await sample(3, [B], 20 * HOUR);
    await sample(3, [C], 5 * DAY);
    expect(list(await all('1h')).map((t: any) => t[0])).toEqual([A]);
    expect(list(await all('24h')).map((t: any) => t[0]).sort()).toEqual([A, B].sort());
    expect(list(await all('7d')).map((t: any) => t[0]).sort()).toEqual([A, B, C].sort());
  });

  it('gives a trend from 6 buyers on', async () => {
    await sample(5, [A]);
    await sample(6, [B]);
    const { hot } = await all();
    expect(hot.map((t: any) => [t.mint, t.trend])).toEqual([
      [B, 'Heating up'],
      [A, null],
    ]);
  });

  it('gives no trend for the last hour, which is never fully read yet', async () => {
    await sample(6, [A], 45 * MIN);
    expect((await all('1h')).hot).toMatchObject([{ mint: A, buyers: 6, trend: null }]);
  });

  it('sampled wallets never change anything nearby, on the map or in the top list', async () => {
    await people(4, [A]);
    const paths = [`/v1/heat?scope=near&cell=${HOME}`, `/v1/heat?scope=near&cell=${HOME}&zoom=3&window=7d`, `/v1/heat/top?cell=${HOME}`];
    const read = async () => Promise.all(paths.map(get));
    const before = await read();
    expect(before[0].people).toBe(4);
    await sample(50, [A, B, C]);
    later(6 * MIN);
    const after = await read();
    const strip = (bodies: any[]) => bodies.map(({ updatedAt: _, ...rest }) => rest);
    expect(strip(after)).toEqual(strip(before));
    expect(after[0].source).toBe('community');
  });

  it('nearby stays empty when there is only a sample', async () => {
    await sample(50, [A]);
    expect(await near()).toMatchObject({ source: 'community', cells: [], hot: [], people: null });
  });

  it('never adds the two together, and prefers Thermal users once they have enough to show', async () => {
    await people(4, [A]);
    await sample(5, [A, B]);
    // 1 token against 2: the sample, without the 4 users.
    expect(await all()).toMatchObject({ source: 'seeker-sample', sampleSize: 5, cells: [], people: null });
    expect(list(await all()).map((t: any) => t[1])).toEqual([5, 5]);

    await people(3, [B]);
    later(MIN);
    // As many tokens as the sample: Thermal users.
    const own = await all();
    expect(own).toMatchObject({ source: 'community', people: 7, cells: [{ people: 7 }] });
    expect(own).not.toHaveProperty('sampleSize');
    expect(list(own)).toEqual([[A, 4], [B, 3]]);

    await sample(5, MINTS);
    later(MIN);
    expect((await all()).source).toBe('seeker-sample');
    await people(3, MINTS.slice(2, 5));
    later(MIN);
    // 5 tokens are enough, even when the sample has 6.
    expect((await all()).source).toBe('community');
  });

  it('leaves out a sampled wallet that is a Thermal user by now, whatever the job does', async () => {
    const wallet = await seedSampled(db, nowSec(), [A]);
    await sample(2, [A]);
    expect((await all()).hot).toHaveLength(1);
    await seedUser(db, { wallet, seenAt: nowSec(), ghost: true });
    later(MIN);
    expect((await all()).hot).toEqual([]);
  });

  it('the token page counts Thermal users only, with the sample in a field of its own', async () => {
    const jupiter = { order: async () => { throw new Error('off'); } };
    const chain = { getMint: async () => null, getHolderKinds: async () => [] };
    const page = createApp({
      db,
      logger: log.logger,
      coingecko: cg.service,
      market: createMarket({ coingecko: cg.service, now: () => clock }),
      solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
      trade: { coingecko: cg.service, chain, jupiter } as never,
      jwtSecret: SECRET,
      now: () => clock,
    });
    cg.state.routes.set(`/tokens/${A}`, { data: { attributes: { name: 'Token A', symbol: 'AAA', decimals: 6, price_usd: '2' } } });
    const local = async (query = '') =>
      ((await (await page.request(`/v1/token/${A}${query}`, { headers: await asViewer() })).json()) as any).local;
    await sample(6, [A]);
    expect(await local()).toEqual({ buyers: null, trend: null, area: 'all', sample: { buyers: 6, trend: 'Heating up', size: 6 } });
    expect(await local(`?cell=${HOME}`)).toEqual({ buyers: null, trend: null, area: 'near' });
    await people(3, [A]);
    later(MIN);
    // Now the list shows Thermal users, so the page does too.
    expect(await local()).toEqual({ buyers: 3, trend: null, area: 'all' });
  });

  it('no sampled address, not even shortened, reaches a response or the log', async () => {
    const owners = Array.from({ length: 12 }, (_, i) => owner([buy(A, HOUR), buy(SKR_MINT, 2 * HOUR), ...(i % 2 ? [buy(B, 3 * HOUR)] : [])]));
    const bot = owner(Array.from({ length: 400 }, (_, i) => buy(A, i * MIN)));
    const pulse = make({ sampleSize: 12 });
    await pulse.fill();
    later(2 * HOUR);
    cg.state.fail = (url) => (url.pathname.includes(owners[0]!) ? 500 : undefined);
    for (let i = 0; i < 12; i++) {
      await pulse.read();
      later(5 * MIN);
    }
    cg.state.fail = () => 429;
    later(2 * HOUR);
    await pulse.read();
    cg.state.fail = () => undefined;
    helius.state.fail = () => 429;
    await db.query('DELETE FROM pulse_wallets WHERE wallet = $1', [owners[1]]);
    await pulse.fill();
    helius.state.fail = () => undefined;
    await deleteOldData(db, nowSec());

    const paths = [
      ...['1h', '24h', '7d'].flatMap((w) => [`/v1/heat?scope=all&window=${w}`, `/v1/heat?scope=near&cell=${HOME}&window=${w}`]),
      `/v1/heat/top?cell=${HOME}`,
      '/v1/trending',
      `/v1/token/${A}`,
      '/v1/me',
      '/v1/health',
    ];
    let text = '';
    for (const path of paths) text += await (await app.request(path)).text();
    expect(text).toContain('seeker-sample');
    text += log.text();
    expect(log.text()).toContain('pulse: sample');
    expect(log.text()).toContain('pulse: read');
    for (const wallet of [...owners, bot]) {
      expect(text).not.toContain(wallet.slice(0, 6));
      expect(text).not.toContain(wallet.slice(-6));
    }
    expect(text).not.toContain('not-a-key');
  });
});
