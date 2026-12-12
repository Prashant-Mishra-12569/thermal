import { latLngToCell } from 'h3-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type AppDeps } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { signSession } from '../src/lib/session.js';
import { createMarket } from '../src/services/market.js';
import { createRooms, newRoomCode, ROOM_CODE } from '../src/services/rooms.js';
import { fakeCoinGecko } from './helpers/coingecko.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { clearAll, seedBuy, seedUser, type SeedUser } from './helpers/seed.js';

const SECRET = 'unit-test-session-secret-0123456789';
const HOUR = 3600;
const HOME = latLngToCell(19.07, 72.87, 7);
const FAR = latLngToCell(1.35, 103.82, 7);
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

let db: Db;
let clock: number;
let log: ReturnType<typeof captureLogger>;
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
  app = start();
});

const nowSec = () => Math.floor(clock / 1000);

function start(over: AppDeps = {}) {
  const cg = fakeCoinGecko(log.logger);
  return createApp({
    db,
    logger: log.logger,
    coingecko: cg.service,
    market: createMarket({ coingecko: cg.service, now: () => clock }),
    solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
    jwtSecret: SECRET,
    now: () => clock,
    ...over,
  });
}

async function person(over: Partial<SeedUser> = {}) {
  const wallet = await seedUser(db, { seenAt: nowSec() - 2 * HOUR, ...over });
  const token = await signSession(SECRET, wallet, over.tier ?? 'seeker', nowSec());
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, body: JSON.parse(text) };
  };
  return {
    wallet,
    send,
    create: async (name = 'Hall B', hours = 8) => (await send('POST', '/v1/rooms', { name, hours })).body.room,
    join: (code: string) => send('POST', `/v1/rooms/${encodeURIComponent(code)}/join`),
    leave: (id: string) => send('POST', `/v1/rooms/${id}/leave`),
    heat: (id: string, window = '24h') => send('GET', `/v1/heat?scope=room&room=${id}&window=${window}`),
    me: async () => (await send('GET', '/v1/me')).body,
    buy: (mint: string, ago = HOUR) => seedBuy(db, wallet, mint, nowSec() - ago),
  };
}

/** A host and others, all in one room. */
async function roomOf(count: number, over: Partial<SeedUser> = {}) {
  const host = await person(over);
  const room = await host.create();
  const people = [host];
  for (let i = 1; i < count; i++) {
    const guest = await person(over);
    expect((await guest.join(room.code)).status).toBe(200);
    people.push(guest);
  }
  return { room, host, people };
}

const later = () => (clock += 61_000);
const failed = (res: { status: number; body: any }) => [res.status, res.body.error?.code];

describe('rooms', () => {
  it('makes a room, puts the host in it, and shows it in /me', async () => {
    const onCheckIn = vi.fn();
    app = start({ onCheckIn });
    const host = await person();
    const res = await host.send('POST', '/v1/rooms', { name: '  Breakpoint \n Hall  B ', hours: 8 });
    expect(res.status).toBe(201);
    const { room } = res.body;
    expect(room).toEqual({
      id: expect.any(String),
      code: expect.stringMatching(ROOM_CODE),
      name: 'Breakpoint Hall B',
      endsAt: nowSec() + 8 * HOUR,
      joinUrl: `https://getthermal.pages.dev/r/${room.code}`,
      members: null,
      joined: true,
      host: true,
    });
    expect((await host.me()).rooms).toEqual([room]);
    // Their trades are read, also without a check-in.
    await vi.waitFor(() => expect(onCheckIn).toHaveBeenCalledExactlyOnceWith(host.wallet));
    const [user] = await db.query('SELECT last_active FROM users');
    expect(Number(user!.last_active)).toBe(nowSec());
  });

  it('accepts names in any script and refuses links, controls and bad lengths', async () => {
    const host = await person();
    const names = ['मुंबई मीटअप', 'Café #1 (main)', 'x', '', 'a'.repeat(41), 'evil.com', 'https://a', '<b>hi</b>', 'a‮b', 5, null];
    const results = [];
    for (const name of names) {
      // Each one later than the hourly limit.
      clock += HOUR * 1000;
      results.push((await host.send('POST', '/v1/rooms', { name, hours: 1 })).status);
    }
    expect(results).toEqual([201, 201, 400, 400, 400, 400, 400, 400, 400, 400, 400]);
  });

  it('refuses a length outside 1 to 72 hours', async () => {
    const host = await person();
    for (const hours of [0, 73, 1.5, '8']) {
      expect((await host.send('POST', '/v1/rooms', { name: 'Hall', hours })).status, String(hours)).toBe(400);
    }
  });

  it('finds and joins by code, however it is typed', async () => {
    const host = await person();
    const room = await host.create();
    const guest = await person();
    const typed = ` ${room.code.slice(0, 3).toLowerCase()}-${room.code.slice(3)} `;
    const found = await guest.send('GET', `/v1/rooms/${encodeURIComponent(typed)}`);
    expect(found.body.room).toMatchObject({ name: 'Hall B', joined: false, host: false });
    const joined = await guest.join(typed);
    expect(joined.body.room).toMatchObject({ id: room.id, joined: true, host: false });
    expect((await guest.join(room.code)).status).toBe(200);
    expect(await db.query('SELECT 1 FROM room_members')).toHaveLength(2);
  });

  it('says so when a code is unknown or not a code', async () => {
    const guest = await person();
    for (const code of ['ZZZZZZ', 'abc', "x' OR 1=1", 'O0O0O0']) {
      expect(failed(await guest.join(code)), code).toEqual([404, 'ROOM_NOT_FOUND']);
    }
  });

  it('closes when its time is over', async () => {
    const { room, host } = await roomOf(1);
    const guest = await person();
    clock += 8 * HOUR * 1000;
    expect(failed(await guest.join(room.code))).toEqual([410, 'ROOM_ENDED']);
    expect(failed(await host.heat(room.id))).toEqual([410, 'ROOM_ENDED']);
    expect((await host.me()).rooms).toEqual([]);
  });

  it('keeps people in one room at a time', async () => {
    const guest = await person();
    const a = await (await person()).create('Room A');
    const b = await (await person()).create('Room B');
    await guest.join(a.code);
    await guest.join(b.code);
    expect((await guest.me()).rooms.map((r: any) => r.name)).toEqual(['Room B']);
    expect(failed(await guest.heat(a.id))).toEqual([404, 'ROOM_NOT_FOUND']);
  });

  it('lets people leave, also twice', async () => {
    const { room, host } = await roomOf(1);
    for (let i = 0; i < 2; i++) expect((await host.leave(room.id)).body).toEqual({ ok: true });
    expect((await host.me()).rooms).toEqual([]);
    expect((await host.leave('nope')).status).toBe(400);
  });

  it('shows how many joined from three on', async () => {
    const { room, host } = await roomOf(2);
    expect((await host.send('GET', `/v1/rooms/${room.code}`)).body.room.members).toBeNull();
    await (await person({ tier: 'explorer' })).join(room.code);
    expect((await host.send('GET', `/v1/rooms/${room.code}`)).body.room.members).toBe(3);
  });

  it('takes nobody in above the limit, but lets members join again', async () => {
    const { room, host } = await roomOf(1);
    await db.query(
      `INSERT INTO users (wallet, tier, last_active, created_at) SELECT 'w' || i, 'explorer', 1, 1 FROM generate_series(1, 999) i`,
    );
    await db.query(`INSERT INTO room_members (room_id, wallet, joined_at) SELECT $1, 'w' || i, 1 FROM generate_series(1, 999) i`, [
      room.id,
    ]);
    expect(failed(await (await person()).join(room.code))).toEqual([409, 'ROOM_FULL']);
    expect((await host.join(room.code)).status).toBe(200);
  });

  it('needs a signed-in user that still exists', async () => {
    const { room } = await roomOf(1);
    for (const [method, path] of [
      ['POST', '/v1/rooms'],
      ['GET', `/v1/rooms/${room.code}`],
      ['POST', `/v1/rooms/${room.code}/join`],
      ['POST', `/v1/rooms/${room.id}/leave`],
      ['GET', `/v1/heat?scope=room&room=${room.id}`],
    ] as const) {
      expect((await app.request(path, { method })).status, path).toBe(401);
    }
    const gone = await person();
    await db.query('DELETE FROM users WHERE wallet = $1', [gone.wallet]);
    expect(failed(await gone.join(room.code))).toEqual([401, 'UNAUTHORIZED']);
  });

  it('limits new rooms and trying codes', async () => {
    const host = await person();
    for (let i = 0; i < 5; i++) expect(await host.create()).toBeTruthy();
    expect((await host.send('POST', '/v1/rooms', { name: 'Hall', hours: 1 })).status).toBe(429);
    const guest = await person();
    for (let i = 0; i < 30; i++) expect((await guest.join('ZZZZZZ')).status).toBe(404);
    expect((await guest.join('ZZZZZZ')).status).toBe(429);
  });

  it('tries another code when one is taken', async () => {
    const codes = ['AAAAAA', 'AAAAAA', 'BBBBBB'];
    const rooms = createRooms({ db, appDomain: 'x.test', now: () => clock, onJoin: () => {}, newCode: () => codes.shift()! });
    const { wallet } = await person();
    expect((await rooms.create(wallet, 'One', 1)).code).toBe('AAAAAA');
    expect((await rooms.create(wallet, 'Two', 1)).code).toBe('BBBBBB');
    expect(newRoomCode()).toMatch(ROOM_CODE);
  });

  it('deleting your data takes you out', async () => {
    const { room, host } = await roomOf(1);
    await host.send('DELETE', '/v1/me');
    expect(await db.query('SELECT 1 FROM room_members')).toEqual([]);
    expect(await db.query('SELECT id, created_by FROM rooms')).toEqual([{ id: room.id, created_by: null }]);
  });
});

describe('GET /v1/heat?scope=room', () => {
  it('shows what members bought, wherever they are', async () => {
    const { room, people } = await roomOf(4, { cell: HOME });
    await db.query('DELETE FROM presence WHERE wallet = $1', [people[1]!.wallet]);
    for (const p of people) await p.buy(BONK);
    for (const p of people.slice(0, 2)) await p.buy(JUP);
    const res = await people[0]!.heat(room.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ source: 'community', area: 'room', people: 4, updatedAt: nowSec() });
    // JUP has only two buyers.
    expect(res.body.hot.map((t: any) => [t.mint, t.buyers])).toEqual([[BONK, 4]]);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('never says where anyone is or who they are', async () => {
    const { room, people } = await roomOf(3, { cell: FAR });
    for (const p of people) await p.buy(BONK);
    const res = await people[0]!.heat(room.id);
    expect(res.body.cells).toEqual([]);
    expect(res.text).not.toContain(FAR);
    for (const p of people) {
      expect(res.text).not.toContain(p.wallet);
      expect(log.text()).not.toContain(p.wallet);
    }
    expect(log.text()).not.toContain(room.code);
    expect(log.text()).not.toContain(room.id);
  });

  it('shows nothing below three, and does not count ghosts and explorers', async () => {
    const { room, people } = await roomOf(3);
    const explorer = await person({ tier: 'explorer' });
    await explorer.join(room.code);
    for (const p of [...people, explorer]) await p.buy(BONK);
    expect((await explorer.heat(room.id)).body).toMatchObject({ people: 3, hot: [{ mint: BONK, buyers: 3 }] });

    await people[2]!.send('PATCH', '/v1/me', { ghost: true });
    later();
    // The ghost still sees the room.
    expect((await people[2]!.heat(room.id)).body).toMatchObject({ people: null, hot: [] });
  });

  it('keeps people from outside out of the numbers', async () => {
    const { room, people } = await roomOf(3);
    const outsider = await person({ cell: HOME });
    for (const p of [...people, outsider]) await p.buy(BONK);
    expect((await people[0]!.heat(room.id)).body.hot[0].buyers).toBe(3);
    expect(failed(await outsider.heat(room.id))).toEqual([404, 'ROOM_NOT_FOUND']);
  });

  it('follows the time window without pointing at one person', async () => {
    const { room, people } = await roomOf(4);
    for (const p of people.slice(0, 3)) await p.buy(BONK, 600);
    await people[3]!.buy(BONK, 20 * HOUR);
    const count = async (window: string) => (await people[0]!.heat(room.id, window)).body.hot[0]?.buyers;
    // The fourth buyer alone would be the difference between 1 h and 24 h.
    expect([await count('1h'), await count('24h'), await count('7d')]).toEqual([3, 3, 3]);
  });

  it('needs a room id', async () => {
    const { send } = await person();
    expect(failed(await send('GET', '/v1/heat?scope=room'))).toEqual([400, 'VALIDATION_ERROR']);
    expect(failed(await send('GET', '/v1/heat?scope=room&room=x'))).toEqual([400, 'VALIDATION_ERROR']);
  });
});
