import { describe, expect, it } from 'vitest';
import {
  cellHeat,
  computeCellHeat,
  isInWindow,
  normalise,
  percentile95,
  rankTokens,
  recency,
  tierWeight,
  trendLabel,
  windowSeconds,
} from '../src/index';
import type { BuyEvent, PresentWallet } from '../src/index';

const NOW = 1_765_500_000;
const HOUR = 3600;

const person = (wallet: string, extra: Partial<PresentWallet> = {}): PresentWallet => ({
  wallet,
  tier: 'seeker',
  cell: 'A',
  ...extra,
});
const buy = (wallet: string, ago = 0, mint = 'M1'): BuyEvent => ({ wallet, mint, ts: NOW - ago });

describe('recency and weights', () => {
  it('decays to 1, 1/e and 1/e^3 at age 0, τ and 3τ', () => {
    expect(recency(0, '24h')).toBe(1);
    expect(recency(2 * HOUR, '24h')).toBeCloseTo(Math.exp(-1), 12);
    expect(recency(6 * HOUR, '24h')).toBeCloseTo(Math.exp(-3), 12);
  });

  it('uses τ = 2 h for 1h and 24h, and 24 h for 7d', () => {
    expect(recency(2 * HOUR, '1h')).toBeCloseTo(Math.exp(-1), 12);
    expect(recency(24 * HOUR, '7d')).toBeCloseTo(Math.exp(-1), 12);
  });

  it('treats a slightly future buy as age 0', () => {
    expect(recency(-5, '1h')).toBe(1);
  });

  it('weights tiers 1, 0.5 and 0', () => {
    expect([tierWeight('seeker'), tierWeight('wallet'), tierWeight('explorer')]).toEqual([1, 0.5, 0]);
  });

  it('knows the window lengths and leaves out the exact start', () => {
    expect([windowSeconds('1h'), windowSeconds('24h'), windowSeconds('7d')]).toEqual([
      3600, 86400, 604800,
    ]);
    expect(isInWindow(NOW - 3600, '1h', NOW)).toBe(false);
    expect(isInWindow(NOW - 3599, '1h', NOW)).toBe(true);
  });
});

describe('computeCellHeat', () => {
  const run = (present: PresentWallet[], buys: BuyEvent[]) =>
    computeCellHeat({ present, buys, window: '24h', now: NOW });

  it('sums weight times recency of the latest buy per wallet', () => {
    const [cell] = run(
      [person('a'), person('b', { tier: 'wallet' }), person('c')],
      [buy('a', 20 * HOUR), buy('a', 2 * HOUR), buy('b', 0)],
    );
    expect(cell!.members).toHaveLength(3);
    expect(cellHeat(cell!)).toBeCloseTo(Math.exp(-1) + 0.5, 12);
  });

  it('returns nothing for empty input', () => {
    expect(run([], [])).toEqual([]);
    expect(run([], [buy('a')])).toEqual([]);
  });

  it('ignores explorers', () => {
    expect(run([person('a', { tier: 'explorer' })], [buy('a')])).toEqual([]);
  });

  it('ignores ghosts', () => {
    expect(run([person('a', { ghost: true })], [buy('a')])).toEqual([]);
  });

  it('ignores buys at or before the window start', () => {
    const [cell] = run([person('a'), person('b')], [buy('a', 24 * HOUR), buy('b', 24 * HOUR - 1)]);
    expect(cell!.members.map((m) => m.heat > 0)).toEqual([false, true]);
  });

  it('orders by heat, then by cell id on ties', () => {
    const groups = run(
      [person('a', { cell: 'C' }), person('b', { cell: 'B' }), person('c', { cell: 'A' }), person('d', { cell: 'D' })],
      [buy('a', HOUR), buy('b', HOUR), buy('d')],
    );
    expect(groups.map((g) => g.cell)).toEqual(['D', 'B', 'C', 'A']);
  });

  it('gives identical output for any input order', () => {
    const present = ['a', 'b', 'c', 'd', 'e'].map((w, i) => person(w, { cell: i % 2 ? 'A' : 'B' }));
    const buys = present.map((p, i) => buy(p.wallet, i * 1234));
    expect(run([...present].reverse(), [...buys].reverse())).toEqual(run(present, buys));
  });
});

describe('normalise', () => {
  it('scales to the 95th percentile and caps at 1', () => {
    const values = Array.from({ length: 21 }, (_, i) => i);
    expect(percentile95(values)).toBeCloseTo(19, 12);
    const out = normalise(values);
    expect(out[0]).toBe(0);
    expect(out[10]).toBeCloseTo(10 / 19, 12);
    expect(out[20]).toBe(1);
  });

  it('gives a single cell 1, and empty or cold input stays empty or 0', () => {
    expect(normalise([0.3])).toEqual([1]);
    expect(normalise([])).toEqual([]);
    expect(normalise([0, 0])).toEqual([0, 0]);
  });

  it('falls back to the maximum when the p95 is 0', () => {
    const out = normalise([...Array.from({ length: 40 }, () => 0), 2]);
    expect(out.at(-1)).toBe(1);
    expect(out[0]).toBe(0);
  });
});

describe('trendLabel', () => {
  it('labels more than +30% as heating up', () => {
    expect(trendLabel(10, 14)).toBe('Heating up');
    expect(trendLabel(0, 3)).toBe('Heating up');
  });

  it('labels less than -30% as cooling down', () => {
    expect(trendLabel(10, 6)).toBe('Cooling down');
    expect(trendLabel(3, 0)).toBe('Cooling down');
  });

  it('gives no label at exactly 30% or when flat', () => {
    expect([trendLabel(10, 13), trendLabel(10, 7), trendLabel(5, 5), trendLabel(0, 0)]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('rankTokens', () => {
  it('counts each wallet once, and orders by weight, buyers, then mint', () => {
    const wallets = [
      person('s1'),
      person('s2'),
      person('w1', { tier: 'wallet' }),
      person('w2', { tier: 'wallet' }),
      person('x', { tier: 'explorer' }),
      person('g', { ghost: true }),
    ];
    const buys = [
      buy('s1', 0, 'C'), buy('s1', 5, 'C'), buy('s1', 9, 'C'),
      buy('w1', 0, 'B'), buy('w2', 0, 'B'),
      buy('s2', 0, 'A'),
      buy('x', 0, 'Z'), buy('g', 0, 'Z'), buy('stranger', 0, 'Z'),
    ];
    const ranked = rankTokens({ wallets, buys, window: '24h', now: NOW });
    expect(ranked.map((t) => [t.mint, t.weight, t.wallets.length])).toEqual([
      ['B', 1, 2],
      ['A', 1, 1],
      ['C', 1, 1],
    ]);
  });

  it('compares the two halves of the window for the trend', () => {
    const wallets = ['a', 'b', 'c'].map((w) => person(w));
    const trendOf = (buys: BuyEvent[]) =>
      rankTokens({ wallets, buys, window: '24h', now: NOW })[0]!.trend;
    expect(trendOf([buy('a', 20 * HOUR), buy('b', HOUR), buy('c', HOUR)])).toBe('Heating up');
    expect(trendOf([buy('a', 20 * HOUR), buy('b', 20 * HOUR), buy('c', HOUR)])).toBe('Cooling down');
    expect(trendOf([buy('a', 20 * HOUR), buy('b', HOUR)])).toBeNull();
  });
});
