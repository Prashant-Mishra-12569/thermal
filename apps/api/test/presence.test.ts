import { cellToParent, gridDisk, latLngToCell } from 'h3-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type AppDeps } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { signSession } from '../src/lib/session.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { clearAll, seedUser } from './helpers/seed.js';
import { createWallet } from './helpers/wallet.js';

const SECRET = 'unit-test-session-secret-0123456789';
const HOME = latLngToCell(19.07, 72.87, 7);
const NEXT = gridDisk(HOME, 1)[1]!;

let db: Db;
let clock: number;
let log: ReturnType<typeof captureLogger>;
beforeAll(async () => {
  ({ db } = await createTestDb());
  await migrate(db);
});
afterAll(() => db.close());
beforeEach(async () => {
  await clearAll(db);
  clock = Date.now();
  log = captureLogger();
});

const nowSec = () => Math.floor(clock / 1000);
const presence = () => db.query('SELECT * FROM presence');

async function setup(user: Partial<Parameters<typeof seedUser>[1]> = {}, over: AppDeps = {}) {
  const app = createApp({
    db,
    logger: log.logger,
    coingecko: { getWalletTrades: async () => [] },
    solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
    jwtSecret: SECRET,
    now: () => clock,
    ...over,
  });
  const wallet = await seedUser(db, { seenAt: nowSec() - 7200, ...user });
  const token = await signSession(SECRET, wallet, 'seeker', nowSec());
  const send = async (method: string, path: string, body: unknown, auth: string | null = token) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (auth) headers.authorization = `Bearer ${auth}`;
    const res = await app.request(path, { method, headers, body: JSON.stringify(body) });
    return { status: res.status, headers: res.headers, body: (await res.json()) as any };
  };
  return { wallet, send, post: (cell: unknown, auth?: string | null) => send('POST', '/v1/presence', { cell }, auth) };
}

describe('POST /v1/presence', () => {
  it('stores a res 7 cell with its parents and marks the user active', async () => {
    const onCheckIn = vi.fn();
    const { wallet, post } = await setup({}, { onCheckIn });
    const res = await post(HOME);
    expect([res.status, res.body]).toEqual([200, { ok: true }]);
    const [row] = await presence();
    expect({ ...row, updated_at: Number(row!.updated_at) }).toEqual({
      wallet,
      h3_r7: HOME,
      h3_r6: cellToParent(HOME, 6),
      h3_r5: cellToParent(HOME, 5),
      h3_r4: cellToParent(HOME, 4),
      updated_at: nowSec(),
    });
    const [user] = await db.query('SELECT last_active FROM users');
    expect(Number(user!.last_active)).toBe(nowSec());
    expect(onCheckIn).toHaveBeenCalledExactlyOnceWith(wallet);
  });

  it('rejects other resolutions, invalid cells and other spellings', async () => {
    const { post } = await setup();
    const bad = [
      latLngToCell(19.07, 72.87, 8),
      cellToParent(HOME, 5),
      'nope',
      '',
      7,
      null,
      HOME.toUpperCase(),
      `0x${HOME}`,
      `${HOME}zz`,
      'f'.repeat(15),
    ];
    for (const cell of bad) {
      const res = await post(cell);
      expect([res.status, res.body.error.code], String(cell)).toEqual([400, 'VALIDATION_ERROR']);
    }
    expect(await presence()).toEqual([]);
    // Bad input does not use up the 2 minute slot.
    expect((await post(HOME)).status).toBe(200);
  });

  it('needs a signed-in user that still exists', async () => {
    const { post } = await setup();
    expect((await post(HOME, null)).status).toBe(401);
    const gone = await signSession(SECRET, createWallet().address, 'seeker', nowSec());
    expect((await post(HOME, gone)).body.error.code).toBe('UNAUTHORIZED');
    expect(await presence()).toEqual([]);
  });

  it('allows one update per 2 minutes', async () => {
    const { post, send } = await setup();
    expect((await post(HOME)).status).toBe(200);
    clock += 119_000;
    const early = await post(NEXT);
    expect([early.status, early.body.error.code, early.headers.get('retry-after')]).toEqual([429, 'RATE_LIMITED', '1']);
    expect((await presence())[0]!.h3_r7).toBe(HOME);
    // Switching ghost mode on and off is no way around it.
    await send('PATCH', '/v1/me', { ghost: true });
    await send('PATCH', '/v1/me', { ghost: false });
    expect((await post(NEXT)).status).toBe(429);
    clock += 1_000;
    expect((await post(NEXT)).status).toBe(200);
    expect((await presence()).map((r) => r.h3_r7)).toEqual([NEXT]);
  });

  it('refuses a ghost and stores nothing', async () => {
    const onCheckIn = vi.fn();
    const { post, send } = await setup({ ghost: true }, { onCheckIn });
    const res = await post(HOME);
    expect([res.status, res.body.error.code]).toEqual([403, 'GHOST_MODE']);
    expect(await presence()).toEqual([]);
    const [user] = await db.query('SELECT last_active FROM users');
    expect(Number(user!.last_active)).toBe(nowSec() - 7200);
    expect(onCheckIn).not.toHaveBeenCalled();
    await send('PATCH', '/v1/me', { ghost: false });
    expect((await post(HOME)).status).toBe(200);
  });

  it('ghost mode removes an existing check-in', async () => {
    const { post, send } = await setup();
    await post(HOME);
    await send('PATCH', '/v1/me', { ghost: true });
    expect(await presence()).toEqual([]);
  });

  it('never logs the cell, and survives a failing follow-up', async () => {
    const { wallet, post } = await setup({}, { onCheckIn: () => Promise.reject(new Error('boom')) });
    expect((await post(HOME)).status).toBe(200);
    await post('not-a-cell');
    await vi.waitFor(() => expect(log.text()).toContain('check-in follow-up failed'));
    for (const cell of [HOME, cellToParent(HOME, 6), cellToParent(HOME, 5), cellToParent(HOME, 4)]) {
      expect(log.text()).not.toContain(cell);
    }
    expect(log.text()).not.toContain(wallet);
  });
});
