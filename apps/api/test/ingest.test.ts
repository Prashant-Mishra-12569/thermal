import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { createIngestor } from '../src/jobs/ingest.js';
import { deleteOldData } from '../src/jobs/retention.js';
import { fakeCoinGecko } from './helpers/coingecko.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { clearAll, seedBuy, seedUser } from './helpers/seed.js';
import { createWallet } from './helpers/wallet.js';

const MIN = 60;
const DAY = 86_400;

let db: Db;
let clock: number;
let log: ReturnType<typeof captureLogger>;
let cg: ReturnType<typeof fakeCoinGecko>;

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
});

const nowSec = () => Math.floor(clock / 1000);
const minute = () => Math.floor(nowSec() / MIN) * MIN;
const make = () => createIngestor({ db, coingecko: cg.service, logger: log.logger, now: () => clock });
const userOf = async (wallet: string) => {
  const [u] = await db.query('SELECT tier, trade_cursor FROM users WHERE wallet = $1', [wallet]);
  return { tier: u!.tier, cursor: u!.trade_cursor === null ? null : Number(u!.trade_cursor) };
};
const stored = async (wallet: string) =>
  (await db.query('SELECT tx_hash, token_mint FROM trades WHERE wallet = $1 ORDER BY block_ts, tx_hash', [wallet])).map(
    (r) => `${r.tx_hash}:${r.token_mint}`,
  );

describe('ingest one wallet', () => {
  it('backfills 7 days the first time, then moves the cursor', async () => {
    const wallet = await seedUser(db, { seenAt: nowSec() });
    cg.trades.set(wallet, [
      { tx: 'new', ts: nowSec() - MIN * 10, to: 'A' },
      { tx: 'old', ts: nowSec() - 6 * DAY, to: 'B' },
      { tx: 'ancient', ts: nowSec() - 8 * DAY, to: 'C' },
    ]);
    await make().ingest(wallet);
    expect(await stored(wallet)).toEqual(['old:B', 'new:A']);
    expect((await userOf(wallet)).cursor).toBe(minute());
    const [row] = await db.query('SELECT volume_usd, amount, pool, block_ts FROM trades WHERE tx_hash = $1', ['new']);
    expect({ ...row, block_ts: Number(row!.block_ts) }).toEqual({
      volume_usd: 10,
      amount: 10,
      pool: 'pool1',
      block_ts: nowSec() - MIN * 10,
    });
  });

  it('re-reads a small overlap without duplicates and picks up late trades', async () => {
    const wallet = await seedUser(db, { seenAt: nowSec() });
    const rows = [{ tx: 't1', ts: nowSec() - 3 * MIN, to: 'A' }];
    cg.trades.set(wallet, rows);
    const ingestor = make();
    await ingestor.ingest(wallet);
    const first = (await userOf(wallet)).cursor!;

    // Happened before the cursor, but CoinGecko lists it only now.
    rows.push({ tx: 'late', ts: first - 10 * MIN, to: 'B' });
    clock += 5 * MIN * 1000;
    await ingestor.ingest(wallet);
    await ingestor.ingest(wallet);
    expect(await stored(wallet)).toEqual(['late:B', 't1:A']);
    const from = cg.tradeCalls()[1]!.searchParams.get('from');
    expect(Date.parse(`${from}Z`) / 1000).toBe(first - 15 * MIN);
  });

  it('corrects a swap that was only partly listed the first time', async () => {
    const wallet = await seedUser(db, { seenAt: nowSec() });
    const rows: Parameters<typeof cg.trades.set>[1] = [{ tx: 'hop', ts: nowSec() - MIN, to: 'A' }];
    cg.trades.set(wallet, rows);
    const ingestor = make();
    await ingestor.ingest(wallet);
    expect(await stored(wallet)).toEqual(['hop:A']);
    rows.push({ tx: 'hop', ts: nowSec() - MIN, from: 'A', to: 'B' });
    await ingestor.ingest(wallet);
    expect(await stored(wallet)).toEqual(['hop:B']);
  });

  it('nets a swap split over two pages', async () => {
    const wallet = await seedUser(db, { seenAt: nowSec() });
    cg.state.pageSize = 1;
    cg.trades.set(wallet, [
      { tx: 'hop', ts: nowSec() - MIN, to: 'A' },
      { tx: 'hop', ts: nowSec() - MIN, from: 'A', to: 'B' },
    ]);
    await make().ingest(wallet);
    expect(await stored(wallet)).toEqual(['hop:B']);
  });

  it('stops at the page limit and drops the transaction that may be incomplete', async () => {
    const wallet = await seedUser(db, { seenAt: nowSec() });
    cg.state.pageSize = 1;
    cg.trades.set(
      wallet,
      Array.from({ length: 12 }, (_, i) => ({ tx: `t${String(i).padStart(2, '0')}`, ts: nowSec() - MIN * (i + 1), to: 'A' })),
    );
    await make().ingest(wallet);
    expect(cg.calls).toHaveLength(10);
    expect(await stored(wallet)).toEqual(['t08:A', 't07:A', 't06:A', 't05:A', 't04:A', 't03:A', 't02:A', 't01:A', 't00:A']);
    expect(log.text()).toContain('too many trades');
  });

  it('keeps the cursor and stores nothing when a later page fails', async () => {
    const cursor = nowSec() - 20 * MIN;
    const wallet = await seedUser(db, { seenAt: nowSec(), cursor });
    cg.state.pageSize = 1;
    cg.trades.set(wallet, [
      { tx: 't1', ts: nowSec() - MIN, to: 'A' },
      { tx: 't2', ts: nowSec() - 2 * MIN, to: 'A' },
    ]);
    cg.state.fail = (url) => (url.searchParams.has('cursor') ? 500 : undefined);
    await make().ingest(wallet);
    expect((await userOf(wallet)).cursor).toBe(cursor);
    expect(await stored(wallet)).toEqual([]);
    cg.state.fail = () => undefined;
    await make().ingest(wallet);
    expect(await stored(wallet)).toEqual(['t2:A', 't1:A']);
  });

  it('skips ghosts, also when ghost mode or a delete happens during the read', async () => {
    const ghost = await seedUser(db, { seenAt: nowSec(), ghost: true });
    const ingestor = make();
    await ingestor.ingest(ghost);
    expect(cg.calls).toHaveLength(0);

    for (const sql of ['UPDATE users SET ghost = TRUE WHERE wallet = $1', 'DELETE FROM users WHERE wallet = $1']) {
      const wallet = await seedUser(db, { seenAt: nowSec() });
      cg.trades.set(wallet, [{ tx: 't1', ts: nowSec() - MIN, to: 'A' }]);
      cg.state.beforeReply = async () => void (await db.query(sql, [wallet]));
      await ingestor.ingest(wallet);
      expect(await stored(wallet)).toEqual([]);
    }
    expect(log.text()).not.toContain('ingest failed');
  });

  it('reads a wallet once when two callers ask at the same time', async () => {
    const wallet = await seedUser(db, { seenAt: nowSec() });
    const ingestor = make();
    await Promise.all([ingestor.ingest(wallet), ingestor.ingest(wallet), ingestor.catchUp(wallet)]);
    expect(cg.calls).toHaveLength(1);
  });

  it('catches up only when the last read is more than 5 minutes old', async () => {
    const ingestor = make();
    const fresh = await seedUser(db, { seenAt: nowSec(), cursor: nowSec() - 5 * MIN });
    const stale = await seedUser(db, { seenAt: nowSec(), cursor: nowSec() - 5 * MIN - 1 });
    const never = await seedUser(db, { seenAt: nowSec() });
    for (const wallet of [fresh, stale, never]) await ingestor.catchUp(wallet);
    expect([fresh, stale, never].map((w) => cg.tradeCalls(w).length)).toEqual([0, 1, 1]);
  });
});

describe('tier after a read', () => {
  const three = (ago: number) => [1, 2, 3].map((i) => ({ tx: `t${i}`, ts: nowSec() - ago * i, to: 'A' }));

  it('turns an explorer with 3 trades in 30 days into a wallet', async () => {
    const wallet = await seedUser(db, { seenAt: nowSec(), tier: 'explorer' });
    cg.trades.set(wallet, three(9 * DAY));
    await make().ingest(wallet);
    expect((await userOf(wallet)).tier).toBe('wallet');
    // Older than the backfill, so not stored as buys.
    expect(await stored(wallet)).toEqual([]);
  });

  it('keeps an explorer whose rows are all one transaction', async () => {
    const wallet = await seedUser(db, { seenAt: nowSec(), tier: 'explorer' });
    cg.trades.set(wallet, ['A', 'B', 'C'].map((to) => ({ tx: 'same', ts: nowSec() - MIN, to })));
    await make().ingest(wallet);
    expect((await userOf(wallet)).tier).toBe('explorer');
  });

  it('never changes a seeker or a wallet', async () => {
    const seeker = await seedUser(db, { seenAt: nowSec(), tier: 'seeker' });
    const trader = await seedUser(db, { seenAt: nowSec(), tier: 'wallet' });
    cg.trades.set(seeker, three(MIN));
    const ingestor = make();
    await ingestor.ingest(seeker);
    await ingestor.ingest(trader);
    expect([(await userOf(seeker)).tier, (await userOf(trader)).tier]).toEqual(['seeker', 'wallet']);
  });
});

describe('scheduled run', () => {
  it('follows the cadence by last open and tier', async () => {
    const add = (seenAgo: number, cursorAgo: number | null, over = {}) =>
      seedUser(db, { seenAt: nowSec() - seenAgo, cursor: cursorAgo === null ? null : minute() - cursorAgo, ...over });
    const due = [
      await add(10 * MIN, 5 * MIN),
      await add(2 * 3600, 30 * MIN),
      await add(10 * MIN, 30 * MIN, { tier: 'explorer' }),
      await add(10 * MIN, null),
    ];
    const notDue = [
      await add(10 * MIN, 2 * MIN),
      await add(2 * 3600, 20 * MIN),
      await add(10 * MIN, 20 * MIN, { tier: 'explorer' }),
      await add(25 * 3600, 30 * 3600),
      await add(10 * MIN, 60 * MIN, { ghost: true }),
    ];
    await make().run();
    expect(due.map((w) => cg.tradeCalls(w).length)).toEqual([1, 1, 1, 1]);
    expect(notDue.map((w) => cg.tradeCalls(w).length)).toEqual([0, 0, 0, 0, 0]);
  });

  it('stops on 429 and continues with the rest next time', async () => {
    const wallets: string[] = [];
    for (let i = 0; i < 12; i++) wallets.push(await seedUser(db, { seenAt: nowSec(), cursor: minute() - (60 - i) * MIN }));
    const blocked = wallets[1]!;
    cg.state.fail = (url) => (url.pathname.includes(blocked) ? 429 : undefined);
    const ingestor = make();
    await ingestor.run();
    const asked = wallets.filter((w) => cg.tradeCalls(w).length);
    expect(asked.length).toBeLessThan(wallets.length);
    expect((await userOf(blocked)).cursor).toBe(minute() - 59 * MIN);
    expect(log.text()).toContain('rate limited');

    cg.state.fail = () => undefined;
    clock += 5 * MIN * 1000;
    await ingestor.run();
    for (const w of wallets) expect((await userOf(w)).cursor).toBeGreaterThanOrEqual(minute() - 5 * MIN);
    expect((await userOf(blocked)).cursor).toBe(minute());
  });

  it('continues past a wallet that fails for another reason', async () => {
    const bad = await seedUser(db, { seenAt: nowSec() });
    const good = await seedUser(db, { seenAt: nowSec(), cursor: minute() - 60 * MIN });
    cg.state.fail = (url) => (url.pathname.includes(bad) ? 500 : undefined);
    await make().run();
    expect([(await userOf(bad)).cursor, (await userOf(good)).cursor]).toEqual([null, minute()]);
    expect(log.text()).not.toContain(bad);
  });

  it('runs at most 3 reads at once, and warns above half of the per-minute limit', async () => {
    await db.query(
      `INSERT INTO users (wallet, tier, last_active, created_at)
       SELECT w, 'seeker', $1, $1 FROM unnest($2::text[]) w`,
      [nowSec(), Array.from({ length: 251 }, () => createWallet().address)],
    );
    let active = 0;
    let peak = 0;
    cg.state.beforeReply = async () => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
    };
    await make().run();
    expect(log.text()).toContain('more than half of the per-minute limit');
    expect(cg.calls).toHaveLength(251);
    expect(peak).toBe(3);
  });

  it('starts nothing after stop', async () => {
    await seedUser(db, { seenAt: nowSec() });
    const ingestor = make();
    await ingestor.stop();
    await ingestor.run();
    expect(cg.calls).toHaveLength(0);
  });
});

describe('retention', () => {
  it('removes old check-ins, trades and ended rooms only', async () => {
    const cell = '8760b1a0effffff';
    const now = nowSec();
    const fresh = await seedUser(db, { seenAt: now - DAY + 1, cell });
    await seedUser(db, { seenAt: now - DAY, cell });
    await seedBuy(db, fresh, 'KEEP', now - 8 * DAY + 1);
    await seedBuy(db, fresh, 'DROP', now - 8 * DAY);
    await db.query(
      `INSERT INTO rooms (id, code, ends_at, created_at)
       VALUES ('old', 'A', $1, 1), ('recent', 'B', $2, 1), ('open', 'C', NULL, 1)`,
      [now - 7 * DAY, now - 7 * DAY + 1],
    );
    await deleteOldData(db, now);
    expect((await db.query('SELECT wallet FROM presence')).map((r) => r.wallet)).toEqual([fresh]);
    expect((await db.query('SELECT token_mint FROM trades')).map((r) => r.token_mint)).toEqual(['KEEP']);
    expect((await db.query('SELECT id FROM rooms ORDER BY id')).map((r) => r.id)).toEqual(['open', 'recent']);
    expect(await db.query('SELECT 1 FROM users')).toHaveLength(2);
  });
});

