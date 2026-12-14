import { latLngToCell } from 'h3-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { finishGhosts } from '../src/db/map.js';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { signSession } from '../src/lib/session.js';
import { createMarket } from '../src/services/market.js';
import { fakeCoinGecko } from './helpers/coingecko.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { clearAll, seedBuy, seedUser } from './helpers/seed.js';

const SECRET = 'unit-test-session-secret-0123456789';
const HOUR = 3600;
const DAY = 24 * HOUR;
const HOME = latLngToCell(19.07, 72.87, 7);
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

let db: Db;
let clock: number;
let app: ReturnType<typeof createApp>;
let cg: ReturnType<typeof fakeCoinGecko>;

beforeAll(async () => {
  ({ db } = await createTestDb());
  await migrate(db);
});
afterAll(() => db.close());
beforeEach(async () => {
  await clearAll(db);
  clock = Date.parse('2026-12-12T10:00:00Z');
  const log = captureLogger();
  cg = fakeCoinGecko(log.logger);
  cg.tokens.set(BONK, { name: 'Bonk', symbol: 'BONK', image: 'https://img.test/bonk.png', price: '0.0000019', change: '2.36' });
  app = createApp({
    db,
    logger: log.logger,
    coingecko: cg.service,
    market: createMarket({ coingecko: cg.service, now: () => clock }),
    solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
    trade: {
      coingecko: cg.service,
      chain: { getMint: async () => null, getHolderKinds: async () => [] },
      jupiter: { order: async () => { throw new Error('off'); } },
    } as never,
    jwtSecret: SECRET,
    now: () => clock,
  });
});

const nowSec = () => Math.floor(clock / 1000);
const later = (sec: number) => (clock += sec * 1000);
const auth = async (wallet: string) => ({ authorization: `Bearer ${await signSession(SECRET, wallet, 'seeker', nowSec())}` });
const call = async (method: string, path: string, wallet?: string, body?: unknown) => {
  const headers: Record<string, string> = wallet ? await auth(wallet) : {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
};
const access = async (wallet: string) => (await call('GET', '/v1/map/access', wallet)).body;
const open = async (wallet: string) => (await call('POST', '/v1/map/open', wallet)).body;
const ghost = (wallet: string, on: boolean) => call('PATCH', '/v1/me', wallet, { ghost: on });
const near = (wallet?: string) => call('GET', `/v1/heat?scope=near&cell=${HOME}`, wallet);
const all = (wallet?: string) => call('GET', '/v1/heat?scope=all', wallet);
/** Three Seeker owners at home who each bought BONK an hour ago. */
async function crowd() {
  const wallets: string[] = [];
  for (let i = 0; i < 3; i++) {
    const wallet = await seedUser(db, { seenAt: nowSec() - 60, cell: HOME });
    await seedBuy(db, wallet, BONK, nowSec() - HOUR);
    wallets.push(wallet);
  }
  return wallets;
}

describe('share to see', () => {
  it('shows nothing nearby and no places to someone who is not signed in, but keeps the global trend', async () => {
    await crowd();
    const n = await near();
    expect(n.status).toBe(200);
    expect(n.body).toMatchObject({ cells: [], hot: [], people: null, locked: { reason: 'share', until: null } });
    const a = await all();
    expect(a.body.cells).toEqual([]);
    expect(a.body.hot.map((h: { mint: string }) => h.mint)).toEqual([BONK]);
    expect(a.body.locked).toEqual({ reason: 'share', until: null });
  });

  it('asks a signed-in user to share their area first', async () => {
    await crowd();
    const me = await seedUser(db, { seenAt: nowSec() });
    expect(await access(me)).toEqual({ open: false, reason: 'share', until: null });
    expect(await open(me)).toEqual({ open: false, reason: 'share', until: null });
    expect((await near(me)).body.locked.reason).toBe('share');
  });

  it('shows the notice to a sharing user, and opens the map for 24 hours once they agree', async () => {
    const [me] = await crowd();
    expect(await access(me!)).toEqual({ open: false, reason: 'notice', until: null });
    expect((await near(me!)).body).toMatchObject({ hot: [], locked: { reason: 'notice' } });
    expect(await open(me!)).toEqual({ open: true, until: nowSec() + DAY });
    const n = await near(me!);
    expect(n.body.locked).toBeUndefined();
    expect(n.body.hot.map((h: { mint: string }) => h.mint)).toEqual([BONK]);
    expect(n.headers.get('cache-control')).toBe('private, no-store');
    expect((await all(me!)).body.cells.length).toBeGreaterThan(0);
    // Opening again does not move the end.
    later(HOUR);
    expect(await access(me!)).toEqual({ open: true, until: nowSec() - HOUR + DAY });
    later(DAY);
    await call('POST', '/v1/presence', me!, { cell: HOME });
    expect(await access(me!)).toEqual({ open: false, reason: 'notice', until: null });
  });

  it('keeps counting someone who turns ghost on after opening the map, for 24 hours, then hides them', async () => {
    const [me, ...others] = await crowd();
    await open(me!);
    later(2 * HOUR);
    const res = await ghost(me!, true);
    expect(res.status).toBe(200);
    expect(res.body.me.ghost).toBe(true);
    // The map closes for them at once, for 24 hours.
    expect(await access(me!)).toEqual({ open: false, reason: 'paused', until: nowSec() + DAY });
    expect((await near(me!)).body).toMatchObject({ hot: [], cells: [], locked: { reason: 'paused' } });
    // They cannot share a new place meanwhile.
    expect((await call('POST', '/v1/presence', me!, { cell: HOME })).status).toBe(403);
    // Others still see three buyers, so the buy still counts.
    await open(others[0]!);
    const seen = async () => (await near(others[0]!)).body.hot[0]?.buyers ?? 0;
    expect(await seen()).toBe(3);
    await finishGhosts(db, nowSec());
    expect(await seen()).toBe(3);
    // Once 24 hours have passed since they opened the map, ghost mode starts for real.
    later(22 * HOUR + 60);
    await finishGhosts(db, nowSec());
    await open(others[0]!);
    expect(await seen()).toBe(0);
    expect((await db.query('SELECT wallet FROM presence WHERE wallet = $1', [me])).length).toBe(0);
    expect((await call('GET', '/v1/me', me!)).body.ghost).toBe(true);
    // The pause ends 24 hours after they turned sharing off.
    expect((await access(me!)).reason).toBe('paused');
    later(2 * HOUR);
    expect(await access(me!)).toEqual({ open: false, reason: 'share', until: null });
  });

  it('keeps the map closed for 24 hours even if they turn sharing back on', async () => {
    const [me] = await crowd();
    await open(me!);
    await ghost(me!, true);
    const until = nowSec() + DAY;
    later(10 * 60);
    expect((await ghost(me!, false)).body.me.ghost).toBe(false);
    expect((await call('POST', '/v1/presence', me!, { cell: HOME })).status).toBe(200);
    expect(await open(me!)).toEqual({ open: false, reason: 'paused', until });
    later(DAY);
    await call('POST', '/v1/presence', me!, { cell: HOME });
    expect(await open(me!)).toEqual({ open: true, until: nowSec() + DAY });
  });

  it('hides a ghost at once when they had not opened the map, with no pause', async () => {
    const [me] = await crowd();
    await ghost(me!, true);
    expect((await db.query('SELECT wallet FROM presence WHERE wallet = $1', [me])).length).toBe(0);
    expect(await access(me!)).toEqual({ open: false, reason: 'share', until: null });
    await ghost(me!, false);
    await call('POST', '/v1/presence', me!, { cell: HOME });
    expect(await access(me!)).toEqual({ open: false, reason: 'notice', until: null });
  });

  it('ignores the place on a token page while the map is closed', async () => {
    const [me] = await crowd();
    cg.state.routes.set(`/tokens/${BONK}`, { data: { attributes: { name: 'Bonk', symbol: 'BONK', decimals: 5, price_usd: '0.0000019' } } });
    const local = async () => (await call('GET', `/v1/token/${BONK}?cell=${HOME}`, me)).body.local;
    const closed = await local();
    expect(closed.area).toBe('all');
    await open(me!);
    expect(await local()).toMatchObject({ buyers: 3, area: 'near' });
  });

  it('needs a sign-in to ask or open', async () => {
    expect((await call('GET', '/v1/map/access')).status).toBe(401);
    expect((await call('POST', '/v1/map/open')).status).toBe(401);
  });

  it('keeps nearby coins out of the top list while closed', async () => {
    const [me] = await crowd();
    expect((await call('GET', `/v1/heat/top?cell=${HOME}`, me)).body.hot).toEqual([]);
    await open(me!);
    expect((await call('GET', `/v1/heat/top?cell=${HOME}`, me)).body.hot.length).toBe(1);
  });
});
