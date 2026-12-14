import { WSOL_MINT } from '@thermal/shared';
import { cellToChildren, cellToParent, gridDisk, gridRing, latLngToCell } from 'h3-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { signSession } from '../src/lib/session.js';
import { zoomToResolution } from '../src/services/heat.js';
import { createMarket } from '../src/services/market.js';
import { fakeCoinGecko } from './helpers/coingecko.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { checkIn } from '../src/db/presence.js';
import { clearAll, seedBuy, seedUser, seedViewer, VIEWER_CELL, type SeedUser } from './helpers/seed.js';
import { createWallet } from './helpers/wallet.js';

const SECRET = 'unit-test-session-secret-0123456789';
const HOUR = 3600;
const HOME = latLngToCell(19.07, 72.87, 7);
const FAR = latLngToCell(1.35, 103.82, 7);
const PARENT = cellToParent(HOME, 6);
const SIBLINGS = gridDisk(HOME, 2).filter((c) => c !== HOME && cellToParent(c, 6) === PARENT);
/** Inside the near disk, in another res 6 cell. */
const EDGE = gridRing(HOME, 2).find((c) => cellToParent(c, 6) !== PARENT)!;
const BEYOND = gridRing(HOME, 3)[0]!;
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const RAY = '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';

let db: Db;
let clock: number;
let cg: ReturnType<typeof fakeCoinGecko>;
let log: ReturnType<typeof captureLogger>;
let app: ReturnType<typeof createApp>;
/** Shares their area and opened the map, so the map is open to them. */
let viewer: string;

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
  cg.tokens.set(BONK, { name: 'Bonk', symbol: 'BONK', image: 'https://img.test/bonk.png', price: '0.0000019', change: '2.36' });
  app = createApp({
    db,
    logger: log.logger,
    coingecko: cg.service,
    market: createMarket({ coingecko: cg.service, now: () => clock }),
    solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
    jwtSecret: SECRET,
    now: () => clock,
  });
  viewer = await seedViewer(db, Math.floor(clock / 1000));
});

const nowSec = () => Math.floor(clock / 1000);
/** People at a cell; each buys the given tokens an hour ago. */
async function people(count: number, cell: string, mints: string[] = [], over: Partial<SeedUser> = {}, ago = HOUR) {
  const wallets: string[] = [];
  for (let i = 0; i < count; i++) {
    const wallet = await seedUser(db, { seenAt: nowSec() - 60, cell, ...over });
    for (const mint of mints) await seedBuy(db, wallet, mint, nowSec() - ago);
    wallets.push(wallet);
  }
  return wallets;
}
/** Asks as the viewer, unless the headers say who asks. */
const get = async (path: string, headers: Record<string, string> = {}) => {
  if (!('authorization' in headers) && !('anon' in headers)) {
    await checkIn(db, viewer, VIEWER_CELL, nowSec());
    await db.query('UPDATE users SET map_pass_at = $2 WHERE wallet = $1', [viewer, nowSec()]);
    headers = { ...headers, authorization: `Bearer ${await signSession(SECRET, viewer, 'explorer', nowSec())}` };
  }
  const { anon: _anon, ...sent } = headers;
  const res = await app.request(path, { headers: sent });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: JSON.parse(text) };
};
const near = (query = '', cell = HOME) => get(`/v1/heat?scope=near&cell=${cell}${query}`);
const all = (query = '') => get(`/v1/heat?scope=all${query}`);
const later = () => (clock += 60_000);
const EMPTY = { source: 'community', cells: [], hot: [], people: null, area: expect.any(String), updatedAt: expect.any(Number) };

describe('GET /v1/heat', () => {
  it('returns cells, hot tokens with details, people and a time', async () => {
    await people(3, HOME, [BONK]);
    const res = await near();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      source: 'community',
      cells: [{ id: HOME, h: 1, people: 3, buyers: 3 }],
      hot: [
        {
          mint: BONK,
          symbol: 'BONK',
          name: 'Bonk',
          image: 'https://img.test/bonk.png',
          price: 0.0000019,
          change24h: 2.36,
          buyers: 3,
          holding: null,
          trend: null,
        },
      ],
      people: 3,
      area: 'near',
      updatedAt: nowSec(),
    });
  });

  it('shows nothing about 2 people, and everything about 3', async () => {
    await people(2, HOME, [BONK]);
    expect((await near()).body).toEqual(EMPTY);
    expect((await all()).body).toEqual(EMPTY);
    await people(1, HOME, [BONK]);
    later();
    expect((await near()).body).toMatchObject({ people: 3, cells: [{ people: 3 }], hot: [{ buyers: 3 }] });
  });

  it('hides a token with 2 buyers, and buyer counts of 0, 1 and 2, all in the same way', async () => {
    const wallets = await people(4, HOME);
    const expected = { cells: [{ id: HOME, h: 0, people: 4, buyers: null }], hot: [], people: 4 };
    for (const wallet of wallets.slice(0, 2)) {
      expect((await near()).body).toMatchObject(expected);
      await seedBuy(db, wallet, BONK, nowSec() - HOUR);
      later();
    }
    expect((await near()).body).toMatchObject(expected);
  });

  it('counts a repeat buyer once', async () => {
    const [a] = await people(3, HOME, [JUP]);
    for (let i = 0; i < 5; i++) await seedBuy(db, a!, BONK, nowSec() - HOUR - i);
    expect((await near()).body.hot.map((t: any) => [t.mint, t.buyers])).toEqual([[JUP, 3]]);
  });

  it('never counts ghosts, explorers or old check-ins', async () => {
    await people(2, HOME, [BONK]);
    await people(3, HOME, [BONK], { ghost: true });
    await people(3, HOME, [BONK], { tier: 'explorer' });
    await people(3, HOME, [BONK], { seenAt: nowSec() - 24 * HOUR });
    expect((await near()).body).toEqual(EMPTY);
    expect((await all()).body).toEqual(EMPTY);
  });

  it('near covers two rings and no more; all covers everyone', async () => {
    await people(3, HOME, [BONK]);
    await people(3, EDGE, [BONK]);
    await people(3, BEYOND, [BONK]);
    await people(3, FAR, [JUP]);
    const res = (await near()).body;
    expect(res.people).toBe(6);
    expect(res.cells.map((c: any) => c.id)).toEqual([HOME, EDGE].sort());
    expect(res.hot.map((t: any) => [t.mint, t.buyers])).toEqual([[BONK, 6]]);
    const world = (await all()).body;
    expect(world.people).toBe(12);
    expect(world.hot.map((t: any) => [t.mint, t.buyers])).toEqual([
      [BONK, 9],
      [JUP, 3],
    ]);
  });

  it('rolls cells up with the zoom, so a spread-out group becomes visible', async () => {
    for (const cell of SIBLINGS.slice(0, 3)) await people(1, cell, [BONK]);
    // Zoomed in, the group still shows, but only as the larger cell it is counted in.
    for (const [zoom, res] of [[12, 6], [10, 6], [8.9, 5], [3, 4]] as const) {
      expect((await near(`&zoom=${zoom}`)).body.cells, `zoom ${zoom}`).toEqual([
        { id: cellToParent(HOME, res), h: 1, people: 3, buyers: 3 },
      ]);
    }
  });

  it('falls back to the region when nearby is quiet, and says so', async () => {
    // Three people in different parts of one city.
    const spread = cellToChildren(cellToParent(HOME, 4), 5).slice(0, 3).map((c) => cellToChildren(c, 7)[0]!);
    for (const cell of spread) await people(1, cell, [BONK]);
    expect((await near()).body).toMatchObject({
      area: 'region',
      people: 3,
      cells: [{ id: cellToParent(HOME, 4), people: 3, buyers: 3 }],
      hot: [{ mint: BONK, buyers: 3 }],
    });
    // Someone far away does not see them.
    expect((await near('', FAR)).body).toEqual(EMPTY);

    await people(3, HOME, [JUP]);
    later();
    expect((await near()).body).toMatchObject({ area: 'near', people: 3, hot: [{ mint: JUP, buyers: 3 }] });
  });

  it('still hides a group of 2 in the region', async () => {
    const [a, b] = cellToChildren(cellToParent(HOME, 4), 6).map((c) => cellToChildren(c, 7)[0]!);
    await people(1, a!, [BONK]);
    await people(1, b!, [BONK]);
    expect((await near()).body).toEqual(EMPTY);
  });

  it('maps zoom to resolution', () => {
    expect([0, 5, 5.9, 6, 8, 9, 10.9, 11, 22].map(zoomToResolution)).toEqual([4, 4, 4, 5, 5, 6, 6, 7, 7]);
  });

  it('does not reveal a single neighbour through another zoom or another cell', async () => {
    await people(3, HOME, [BONK]);
    await people(1, SIBLINGS[0]!, [BONK]);
    for (const path of ['&zoom=12', '&zoom=9', '&zoom=6', '&zoom=2']) {
      const { body } = await near(path);
      expect([body.people, body.cells[0].people, body.cells[0].buyers, body.hot[0].buyers]).toEqual([3, 3, 3, 3]);
    }
    for (const cell of gridDisk(HOME, 1)) expect((await near('', cell)).body.people).toBe(3);
  });

  it('keeps someone who chose the larger area out of the small cells', async () => {
    await people(2, HOME, [BONK]);
    await people(1, HOME, [BONK], { areaRes: 6 });
    for (const zoom of [12, 9]) {
      expect((await near(`&zoom=${zoom}`)).body.cells).toEqual([{ id: PARENT, h: 1, people: 3, buyers: 3 }]);
    }
  });

  it('uses the time window', async () => {
    await people(3, HOME, [BONK], {}, 30 * 60);
    await people(3, HOME, [JUP], {}, 5 * HOUR);
    await people(3, HOME, [RAY], {}, 3 * 24 * HOUR);
    const mints = async (w: string) => (await near(`&window=${w}`)).body.hot.map((t: any) => t.mint).sort();
    expect(await mints('1h')).toEqual([BONK]);
    expect(await mints('24h')).toEqual([BONK, JUP].sort());
    expect(await mints('7d')).toEqual([BONK, JUP, RAY].sort());
  });

  it('three cheap wallets cannot fake a glow or a hot token', async () => {
    const wallets = await people(3, HOME, [BONK], { tier: 'wallet' });
    expect((await near()).body).toMatchObject({ cells: [], hot: [] });
    later();
    await db.query(`UPDATE users SET tier = 'seeker' WHERE wallet = $1`, [wallets[0]]);
    const { body } = await near();
    expect(body.cells).toHaveLength(1);
    expect(body.hot[0]).toMatchObject({ mint: BONK, buyers: 3 });
  });

  it('counts new wallets funded from an exchange, but never lets them light a place alone', async () => {
    const exchange = createWallet().address;
    const fresh = { tier: 'explorer' as const, funderKind: 'exchange' as const };
    // Ten new wallets, each funded by its own withdrawal: still not enough.
    for (let i = 0; i < 10; i++) await people(1, HOME, [BONK], { ...fresh, funder: exchange });
    expect((await near()).body).toEqual(EMPTY);
    expect((await all()).body).toEqual(EMPTY);
    // A Seeker owner makes it real, and every newcomer then counts as a person.
    later();
    await people(1, HOME, [BONK]);
    const { body } = await near();
    expect(body.people).toBe(11);
    expect(body.hot[0]).toMatchObject({ mint: BONK, buyers: 11 });
  });

  it('never counts a new wallet with no exchange behind it', async () => {
    await people(2, HOME, [BONK]);
    await people(3, HOME, [BONK], { tier: 'explorer', funder: createWallet().address, funderKind: 'personal' });
    await people(3, HOME, [BONK], { tier: 'explorer', funder: createWallet().address, funderKind: 'unclear' });
    expect((await near()).body).toEqual(EMPTY);
  });

  it('counts wallets funded by one personal wallet as one person', async () => {
    const me = createWallet().address;
    // Ten trading wallets, all filled from one wallet: one person, however many there are.
    await people(10, HOME, [BONK], { tier: 'wallet', funder: me, funderKind: 'personal' });
    await people(1, HOME, [BONK]);
    expect((await near()).body).toEqual(EMPTY);
    later();
    await people(1, HOME, [BONK]);
    const { body } = await near();
    expect(body.people).toBe(3);
    expect(body.cells).toEqual([{ id: HOME, h: expect.any(Number), people: 3, buyers: 3 }]);
    expect(body.hot[0]).toMatchObject({ mint: BONK, buyers: 3 });
  });

  it('counts a wallet that funded another as the same person', async () => {
    const [first] = await people(1, HOME, [BONK]);
    await people(1, HOME, [BONK], { funder: first, funderKind: 'unclear' });
    await people(1, HOME, [BONK], { tier: 'wallet', funder: first, funderKind: 'exchange' });
    expect((await near()).body).toEqual(EMPTY);
    later();
    await people(2, HOME, [BONK]);
    expect((await near()).body.people).toBe(3);
  });

  it('keeps people funded from the same exchange apart', async () => {
    const exchange = createWallet().address;
    await people(3, HOME, [BONK], { funder: exchange, funderKind: 'exchange' });
    const { body } = await near();
    expect(body.people).toBe(3);
    expect(body.hot[0]).toMatchObject({ buyers: 3 });
  });

  it('gives a trend only with at least 6 buyers', async () => {
    await people(5, HOME, [BONK]);
    expect((await near()).body.hot[0]).toMatchObject({ buyers: 5, trend: null });
    await people(1, HOME, [BONK]);
    later();
    expect((await near()).body.hot[0]).toMatchObject({ buyers: 6, trend: 'Heating up' });
  });

  it('lists at most 20 tokens', async () => {
    await people(3, HOME, Array.from({ length: 22 }, () => createWallet().address));
    expect((await near()).body.hot).toHaveLength(20);
  });

  it('caches for 60 seconds', async () => {
    await people(3, HOME, [BONK]);
    await near();
    const calls = cg.calls.length;
    await people(1, HOME, [BONK]);
    clock += 59_000;
    expect((await near()).body.people).toBe(3);
    expect(cg.calls.length).toBe(calls);
    clock += 1_000;
    expect((await near()).body.people).toBe(4);
  });

  it('returns null details when a lookup fails or the token is unknown', async () => {
    await people(3, HOME, [BONK, JUP]);
    const none = { symbol: null, name: null, image: null, price: null, change24h: null };
    cg.state.fail = () => 500;
    const failed = (await near()).body.hot;
    expect(failed).toHaveLength(2);
    for (const t of failed) expect(t).toMatchObject({ ...none, buyers: 3 });
    cg.state.fail = () => undefined;
    later();
    const hot = (await near()).body.hot;
    expect(hot.find((t: any) => t.mint === BONK).symbol).toBe('BONK');
    expect(hot.find((t: any) => t.mint === JUP)).toMatchObject(none);
  });

  it('asks for token details in one batch, and only for prices again later', async () => {
    await people(3, HOME, [BONK, JUP]);
    await near();
    expect(cg.calls.map((u) => u.pathname.split('/solana/')[1]!.split('/').slice(0, 2).join('/'))).toEqual([
      'tokens/multi',
      `token_price/${[WSOL_MINT, ...[BONK, JUP].sort()].join('%2C')}`,
    ]);
    later();
    await near();
    expect(cg.calls).toHaveLength(3);
  });

  it('leaves out dollars and staked SOL, known or new', async () => {
    const known = 'JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD';
    cg.tokens.set(WSOL_MINT, { name: 'SOL', symbol: 'SOL', image: 'https://img.test/s.png', price: '58', change: '1' });
    cg.tokens.set(RAY, { name: 'New Dollar', symbol: 'NEWD', image: 'https://img.test/d.png', price: '1.001', change: '0.02' });
    cg.tokens.set(JUP, { name: 'New Staked SOL', symbol: 'newSOL', image: 'https://img.test/n.png', price: '61.5', change: '1' });
    await people(3, HOME, [BONK, RAY, JUP, known]);
    expect((await near()).body.hot.map((t: any) => t.mint)).toEqual([BONK]);
  });

  it('lets our website read it, and no other site', async () => {
    const from = async (origin: string, path = '/v1/heat?scope=all') =>
      (await app.request(path, { headers: { origin } })).headers.get('access-control-allow-origin');
    expect(await from('https://getthermal.pages.dev')).toBe('https://getthermal.pages.dev');
    expect(await from('https://evil.test')).toBeNull();
    expect(await from('https://getthermal.pages.dev', '/v1/me')).toBeNull();
  });

  it('rejects bad input', async () => {
    for (const q of ['scope=near', 'scope=near&cell=nope', `scope=near&cell=${PARENT}`, 'scope=x', 'scope=all&window=2h', 'scope=all&zoom=x']) {
      const res = await get(`/v1/heat?${q}`);
      expect([res.status, res.body.error.code], q).toEqual([400, 'VALIDATION_ERROR']);
    }
  });

  it('works without a token, with a stricter limit', async () => {
    const hit = async (n: number, headers: Record<string, string>) => {
      let last = 0;
      for (let i = 0; i < n; i++) last = (await get('/v1/heat?scope=all', headers)).status;
      return last;
    };
    const ip = { 'x-real-ip': '1.2.3.4', anon: '1' };
    expect(await hit(60, ip)).toBe(200);
    expect(await hit(1, ip)).toBe(429);
    const token = await signSession(SECRET, createWallet().address, 'seeker', Math.floor(Date.now() / 1000));
    const auth = { 'x-real-ip': '1.2.3.4', authorization: `Bearer ${token}` };
    expect(await hit(120, auth)).toBe(200);
    expect(await hit(1, auth)).toBe(429);
  });

  it('never returns or logs a wallet address', async () => {
    const wallets = [
      ...(await people(4, HOME, [BONK, JUP])),
      ...(await people(2, SIBLINGS[0]!, [BONK])),
      ...(await people(3, FAR, [JUP], { tier: 'wallet' })),
    ];
    const token = await signSession(SECRET, wallets[0]!, 'seeker', Math.floor(Date.now() / 1000));
    const paths = ['near', 'all'].flatMap((scope) =>
      ['1h', '24h', '7d'].flatMap((w) => [2, 7, 9, 12].map((z) => `/v1/heat?scope=${scope}&cell=${HOME}&window=${w}&zoom=${z}`)),
    );
    let seen = '';
    for (const path of [...paths, `/v1/heat/top?cell=${HOME}`]) {
      seen += (await get(path, { authorization: `Bearer ${token}` })).text;
    }
    expect(seen).toContain(BONK);
    for (const wallet of wallets) {
      expect(seen).not.toContain(wallet);
      expect(log.text()).not.toContain(wallet);
    }
    expect(seen).not.toMatch(/weight|wallet|tier/);
  });
});

describe('GET /v1/heat/top', () => {
  it('returns the top 3 near the cell, cached for 5 minutes', async () => {
    const mints = Array.from({ length: 4 }, () => createWallet().address);
    const wallets = await people(3, HOME, mints);
    await people(1, HOME, mints.slice(0, 3));
    const res = await get(`/v1/heat/top?cell=${HOME}`);
    expect(Object.keys(res.body).sort()).toEqual(['hot', 'updatedAt']);
    expect(res.body.hot.map((t: any) => t.mint).sort()).toEqual(mints.slice(0, 3).sort());
    await db.query('DELETE FROM users WHERE wallet = $1', [wallets[0]]);
    await db.query('DELETE FROM users WHERE wallet = $1', [wallets[1]]);
    clock += 299_000;
    expect((await get(`/v1/heat/top?cell=${HOME}`)).body).toEqual(res.body);
    clock += 1_000;
    expect((await get(`/v1/heat/top?cell=${HOME}`)).body.hot).toEqual([]);
    expect((await get('/v1/heat/top')).status).toBe(400);
  });
});

describe('GET /v1/trending', () => {
  const pool = {
    attributes: {
      address: 'pool1',
      name: 'BONK / SOL',
      base_token_price_usd: '0.0000019',
      reserve_in_usd: '328244.39',
      price_change_percentage: { m5: '-4.7', h24: '355.667' },
      volume_usd: { h24: '15013416.8' },
    },
    relationships: { base_token: { data: { id: `solana_${BONK}`, type: 'token' } } },
  };
  const included = [{ id: `solana_${BONK}`, attributes: { address: BONK, name: 'Bonk', symbol: 'BONK', image_url: 'missing.png' } }];

  it('returns a labelled global list, cached', async () => {
    cg.state.trending = { data: [pool], included };
    const res = await get('/v1/trending');
    expect(res.body).toEqual({
      scope: 'global',
      title: 'Trending on Solana',
      source: 'CoinGecko',
      pools: [
        {
          pool: 'pool1',
          pair: 'BONK / SOL',
          mint: BONK,
          symbol: 'BONK',
          name: 'Bonk',
          image: null,
          price: 0.0000019,
          change24h: 355.667,
          volume24h: 15013416.8,
          liquidity: 328244.39,
        },
      ],
      updatedAt: nowSec(),
    });
    await get('/v1/trending');
    expect(cg.calls).toHaveLength(1);
  });

  it('serves the last good list for an hour when CoinGecko fails, then 502', async () => {
    cg.state.fail = () => 500;
    expect((await get('/v1/trending')).body.error.code).toBe('UPSTREAM_ERROR');
    cg.state.fail = () => undefined;
    cg.state.trending = { data: [pool], included };
    const good = (await get('/v1/trending')).body;
    cg.state.fail = () => 429;
    clock += 59 * 60_000;
    expect((await get('/v1/trending')).body).toEqual(good);
    clock += 2 * 60_000;
    expect((await get('/v1/trending')).status).toBe(502);
  });
});

it('answers 503 when the server is not set up', async () => {
  app = createApp({ logger: log.logger });
  for (const path of ['/v1/heat?scope=all', '/v1/heat/top', '/v1/trending']) expect((await get(path)).status).toBe(503);
});
