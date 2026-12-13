import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { createHoldings, readHoldings } from '../src/jobs/holdings.js';
import { CoinGeckoError } from '../src/services/coingecko.js';
import { createHeat } from '../src/services/heat.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { clearAll, seedBuy, seedSampled, seedUser } from './helpers/seed.js';

const NOW = Date.parse('2026-12-12T10:00:00Z');
const T = NOW / 1000;
const HOUR = 3600;
const HOME = '87608b0a1ffffff';
const JUP = 'JUP';
const BONK = 'BONK';

let db: Db;
let clock: number;
let log: ReturnType<typeof captureLogger>;
let cg: ReturnType<typeof vi.fn>;
/** What CoinGecko says each wallet has. */
let has: Map<string, Record<string, string>>;

beforeAll(async () => {
  ({ db } = await createTestDb());
  await migrate(db);
});
afterAll(() => db.close());
beforeEach(async () => {
  await clearAll(db);
  clock = NOW;
  log = captureLogger();
  has = new Map();
  cg = vi.fn(async ({ params }: { params: { address: string } }) => answer(has.get(params.address) ?? {}));
});

const answer = (amounts: Record<string, string | null>, total = Object.keys(amounts).length) => ({
  data: {
    attributes: { total_holdings: total, balances: Object.entries(amounts).map(([address, balance]) => ({ address, balance })) },
  },
});
const job = () => createHoldings({ db, coingecko: { cg } as never, logger: log.logger, now: () => clock });
const hot = async (scope: 'all' | 'near' = 'all') => {
  const heat = createHeat({ db, market: { getTokens: async () => new Map() }, now: () => clock });
  const { hot } = await heat.heat(scope === 'all' ? { scope } : { scope, cell: HOME }, '24h', 7);
  return Object.fromEntries(hot.map((t) => [t.mint, [t.buyers, t.holding]]));
};
/** Each bought 100 JUP. `left` is what they have now. */
async function buyers(left: (number | null)[], mint = JUP) {
  const wallets: string[] = [];
  for (const amount of left) {
    const wallet = await seedUser(db, { seenAt: T - 60, cell: HOME });
    await seedBuy(db, wallet, mint, T - HOUR, 100);
    if (amount !== null) has.set(wallet, { [mint]: String(amount) });
    // What is gone was sold.
    const sold = 100 - (amount ?? 0);
    if (sold > 0) {
      await db.query('INSERT INTO sells (tx_hash, wallet, token_mint, volume_usd, amount, block_ts) VALUES ($1, $2, $3, 10, $4, $5)', [
        `sale-${wallet}`,
        wallet,
        mint,
        sold,
        T - 60,
      ]);
    }
    wallets.push(wallet);
  }
  return wallets;
}

describe('still holding', () => {
  it('counts buyers who kept more than a tenth', async () => {
    await buyers([100, 250, 10.5, 10, null]);
    expect(await hot()).toEqual({ JUP: [5, null] });
    await job().run();
    clock += 61_000;
    expect(await hot()).toEqual({ JUP: [5, 3] });
    expect(await hot('near')).toEqual({ JUP: [5, 3] });
  });

  it('counts someone who only moved it, for example to stake it', async () => {
    const wallets = await buyers([100, 100, null, null]);
    await db.query('DELETE FROM sells WHERE wallet = $1', [wallets[2]]);
    await job().run();
    expect(await hot()).toEqual({ JUP: [4, 3] });
  });

  it('says "few" instead of a number that points at one or two people', async () => {
    await buyers([100, 100, 0]);
    await job().run();
    expect(await hot()).toEqual({ JUP: [3, 'few'] });
  });

  it('says nothing while one of them is unknown, or when the check is old', async () => {
    const [first] = await buyers([100, 100, 100]);
    await job().run();
    expect(await hot()).toEqual({ JUP: [3, 3] });
    clock += 8 * HOUR * 1000;
    await db.query('UPDATE holdings SET checked_at = $1 WHERE wallet <> $2', [clock / 1000, first]);
    expect(await hot()).toEqual({ JUP: [3, null] });
  });

  it('does not go silent because one newcomer was not checked yet, and never counts them', async () => {
    await buyers(Array.from({ length: 12 }, () => 100));
    await job().run();
    await buyers([100]);
    clock += 61_000;
    expect(await hot()).toEqual({ JUP: [13, 12] });
  });

  it('compares with everything bought this week', async () => {
    const wallets = await buyers([15, 15, 15, 15]);
    await seedBuy(db, wallets[0]!, JUP, T - 3 * 24 * HOUR, 100);
    await db.query('UPDATE sells SET amount = 185 WHERE wallet = $1', [wallets[0]]);
    await job().run();
    // 15 of 200 is less than a tenth.
    expect(await hot()).toEqual({ JUP: [4, 3] });
  });

  it('works for the sample too', async () => {
    for (let i = 0; i < 4; i++) {
      const wallet = await seedSampled(db, T, [JUP], HOUR);
      await db.query('UPDATE pulse_trades SET amount = 100');
      has.set(wallet, { [JUP]: '90' });
    }
    await job().run();
    expect(await hot()).toEqual({ JUP: [4, 4] });
  });
});

describe('the job', () => {
  it('asks only about tokens that are shown, once per wallet, and not again too soon', async () => {
    const wallets = await buyers([100, 100, 100]);
    await seedBuy(db, wallets[0]!, BONK, T - HOUR, 5);
    const lonely = await seedUser(db, { seenAt: T, cell: HOME });
    await seedBuy(db, lonely, BONK, T - HOUR, 5);
    const ghosts = await seedUser(db, { seenAt: T, ghost: true });
    await seedBuy(db, ghosts, JUP, T - HOUR, 5);
    const asked = () => cg.mock.calls.map(([r]) => r.params.address).sort();

    await job().run();
    expect(asked()).toEqual([...wallets].sort());
    expect(await db.query('SELECT DISTINCT token_mint FROM holdings')).toEqual([{ token_mint: JUP }]);
    clock += 20 * 60_000;
    await job().run();
    expect(cg).toHaveBeenCalledTimes(3);
    clock += 10 * 60_000;
    await job().run();
    expect(cg).toHaveBeenCalledTimes(6);
  });

  it('keeps within its own budget', async () => {
    await buyers([1, 1, 1, 1]);
    await db.query(`INSERT INTO pulse_budget (kind, credits, updated_at) VALUES ('holding', 2, $1)`, [T]);
    await job().run();
    expect(cg).toHaveBeenCalledTimes(2);
  });

  it('stops when CoinGecko says it is too much, and never names a wallet in the logs', async () => {
    const wallets = await buyers([1, 1, 1, 1, 1, 1]);
    cg.mockRejectedValue(new CoinGeckoError(429, 'RATE_LIMITED', 'x'));
    await job().run();
    expect(cg.mock.calls.length).toBeLessThanOrEqual(3);
    cg.mockRejectedValue(new Error(`boom ${wallets[0]}`));
    await job().run();
    for (const wallet of wallets) expect(log.text()).not.toContain(wallet);
    expect(log.text()).toContain('holdings failed');
  });

  it('keeps nothing about someone who left meanwhile', async () => {
    await buyers([1, 1, 1]);
    cg.mockImplementation(async () => {
      await db.query('DELETE FROM users');
      return answer({ JUP: '1' });
    });
    await job().run();
    expect(await db.query('SELECT 1 FROM holdings')).toEqual([]);
  });
});

it('does not guess when the list is cut or an amount is missing', async () => {
  const read = async (reply: unknown) => [
    ...(await readHoldings({ cg: async () => reply } as never, 'W', ['A', 'B'])).amounts.values(),
  ];
  expect(await read(answer({ A: '1.5' }))).toEqual([1.5, 0]);
  expect(await read(answer({ A: '1.5' }, 999))).toEqual([1.5, null]);
  expect(await read(answer({ A: null }))).toEqual([null, 0]);
});

it('reads on for wallets with more tokens than fit on a page, but not without end', async () => {
  const pages = [answer({ X: '1' }, 3), answer({ Y: '2' }, 3), answer({ A: '7' }, 3)];
  const cg = vi.fn(async ({ query }: { query: { page: number } }) => pages[query.page - 1]);
  const { amounts, pages: read } = await readHoldings({ cg } as never, 'W', ['A', 'B']);
  expect([...amounts.values(), read]).toEqual([7, 0, 3]);
  // Found on the first page: nothing more to ask.
  cg.mockClear();
  expect((await readHoldings({ cg } as never, 'W', ['X'])).pages).toBe(1);
});
