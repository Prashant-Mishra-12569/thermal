import { describe, expect, it } from 'vitest';
import {
  compactCount,
  compactUsd,
  formatPct,
  formatPrice,
  formatSol,
  timeAgo,
  truncateAddress,
  usdToBaseUnits,
  WSOL_MINT,
} from '../src/index';

const all = <T, R>(fn: (value: T) => R, cases: [T, R][]) =>
  expect(cases.map(([value]) => fn(value))).toEqual(cases.map(([, result]) => result));

describe('formatPrice', () => {
  it('shows tiny prices in full, without exponents', () => {
    all(formatPrice, [
      [0.00001234, '$0.00001234'],
      ['0.0000163982437483064771772377881964738045805120182287899686435405784', '$0.0000164'],
      [1e-10, '$0.0000000001'],
      [1e-16, '<$0.000000000000001'],
      [0.00999999, '$0.01'],
    ]);
  });

  it('shows normal and large prices', () => {
    all(formatPrice, [
      [0, '$0'],
      [0.1234, '$0.1234'],
      [0.5, '$0.50'],
      [0.99999, '$1.00'],
      [1, '$1.00'],
      [999.999, '$1,000.00'],
      [1234567.891, '$1,234,567.89'],
    ]);
  });

  it('shows a dash when there is no price', () => {
    all(formatPrice, [[null, '–'], [undefined, '–'], ['', '–'], ['abc', '–'], [-1, '–'], [Number.NaN, '–']]);
  });
});

it('formatPct', () => {
  all(formatPct, [[12.34, '12.3%'], ['-3.44', '-3.4%'], [5, '5%'], [0, '0%'], [0.01, '<0.1%'], [1234.5, '1,235%'], [null, '–']]);
  expect(formatPct(2.5, { signed: true })).toBe('+2.5%');
  expect(formatPct(-2.5, { signed: true })).toBe('-2.5%');
});

it('compactCount and compactUsd', () => {
  all(compactCount, [
    [0, '0'], [999, '999'], [1000, '1k'], [1234, '1.2k'], [9960, '10k'], [12345, '12k'],
    [999_500, '1M'], [3_400_000, '3.4M'], [2_000_000_000, '2B'], [-1500, '-1.5k'], [null, '–'],
  ]);
  expect([compactUsd('12000'), compactUsd(null)]).toEqual(['$12k', '–']);
});

it('timeAgo', () => {
  const now = 1_765_500_000;
  all((sec: number) => timeAgo(now, now - sec), [
    [-5, 'just now'], [59, 'just now'], [60, '1 min ago'], [240, '4 min ago'], [3600, '1 hour ago'],
    [18000, '5 hours ago'], [86400, '1 day ago'], [12 * 86400, '12 days ago'],
    [90 * 86400, '3 months ago'], [364 * 86400, '11 months ago'], [800 * 86400, '2 years ago'],
  ]);
});

it('formatSol', () => {
  all(formatSol, [
    [0n, '0 SOL'], [4_000_000n, '0.004 SOL'], [1_250_000_000, '1.25 SOL'], [1n, '<0.0001 SOL'],
    [1_234_000_000_000n, '1,234 SOL'], [999_999_999n, '1 SOL'], [-4_000_000n, '-0.004 SOL'],
  ]);
});

describe('usdToBaseUnits', () => {
  it('converts with the right decimals and rounds down', () => {
    expect(usdToBaseUnits(10, 1, 6)).toBe(10_000_000n);
    expect(usdToBaseUnits(10, '106.496866', 9)).toBe(93_899_476n);
    expect(usdToBaseUnits(1, 3, 6)).toBe(333_333n);
    expect(usdToBaseUnits('0.1', 0.1, 0)).toBe(1n);
  });

  it('stays exact for tiny prices and exponent numbers', () => {
    expect(usdToBaseUnits(100, 1e-9, 9)).toBe(100_000_000_000_000_000_000n);
    expect(usdToBaseUnits(100, '0.000000001', 9)).toBe(usdToBaseUnits(100, 1e-9, 9));
  });

  it('rejects bad input', () => {
    const bad: [number | string, number | string, number][] = [
      [10, 0, 6], [10, -1, 6], [-10, 1, 6], [Number.NaN, 1, 6], [10, 'abc', 6], [10, 1, 1.5], [10, 1, 19],
    ];
    for (const args of bad) expect(() => usdToBaseUnits(...args)).toThrow(RangeError);
  });
});

it('truncateAddress', () => {
  expect(truncateAddress(WSOL_MINT)).toBe('So11…1112');
  expect(truncateAddress('short')).toBe('short');
});
