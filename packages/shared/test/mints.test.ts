import { describe, expect, it } from 'vitest';
import {
  assertBuyWithinCap,
  BuyLimitError,
  isExcludedMint,
  K_ANON,
  MAX_BUY_USD,
  MIN_BUY_USD,
  MIN_QUALIFYING_USD,
  NATIVE_SOL_ADDRESS,
  PYUSD_MINT,
  SKR_DECIMALS,
  SKR_MINT,
  SOL_DECIMALS,
  USDC_DECIMALS,
  USDC_MINT,
  USDT_MINT,
  WSOL_MINT,
} from '../src/index';

describe('mints', () => {
  it('excludes the stablecoins', () => {
    expect([USDC_MINT, USDT_MINT, PYUSD_MINT].every(isExcludedMint)).toBe(true);
  });

  it('excludes SOL in both forms', () => {
    expect([WSOL_MINT, NATIVE_SOL_ADDRESS].every(isExcludedMint)).toBe(true);
  });

  it('keeps SKR, and knows the decimals', () => {
    expect(isExcludedMint(SKR_MINT)).toBe(false);
    expect([SKR_DECIMALS, USDC_DECIMALS, SOL_DECIMALS]).toEqual([6, 6, 9]);
  });
});

describe('limits', () => {
  it('has the agreed values', () => {
    expect([MIN_BUY_USD, MAX_BUY_USD, MIN_QUALIFYING_USD, K_ANON]).toEqual([1, 100, 5, 3]);
  });

  it('allows up to $100', () => {
    expect(() => assertBuyWithinCap(0.5)).not.toThrow();
    expect(() => assertBuyWithinCap(100)).not.toThrow();
  });

  it('rejects more than $100 and amounts that make no sense', () => {
    const codeOf = (usd: number) => {
      try {
        assertBuyWithinCap(usd);
      } catch (error) {
        return error instanceof BuyLimitError ? error.code : 'other';
      }
      return 'none';
    };
    expect(codeOf(100.01)).toBe('over_cap');
    expect([0, -1, Number.NaN, Number.POSITIVE_INFINITY].map(codeOf)).toEqual(
      Array.from({ length: 4 }, () => 'invalid_amount'),
    );
  });
});
