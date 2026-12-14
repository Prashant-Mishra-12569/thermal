import { describe, expect, it } from 'vitest';
import {
  isCounted,
  isNewcomer,
  MAX_NEWCOMER_TRUST,
  MIN_TRUST,
  NEWCOMER_TRUST,
  rankTokens,
  totalTrust,
  trustOf,
  trustScore,
} from '../src/index';
import type { BuyEvent, ScopeWallet } from '../src/index';

const NOW = 1_765_500_000;
const buy = (wallet: string, mint = 'M1'): BuyEvent => ({ wallet, mint, ts: NOW - 60 });

describe('trust score', () => {
  it('takes the best check a wallet passes, never a sum', () => {
    expect(trustScore('seeker', false)).toBe(1);
    expect(trustScore('seeker', true)).toBe(1);
    expect(trustScore('wallet', false)).toBe(0.5);
    expect(trustScore('wallet', true)).toBe(0.5);
    expect(trustScore('explorer', true)).toBe(NEWCOMER_TRUST);
    expect(trustScore('explorer', false)).toBe(0);
  });

  it('calls only the exchange-funded wallets newcomers', () => {
    expect(isNewcomer(NEWCOMER_TRUST)).toBe(true);
    expect([0, 0.5, 1].map(isNewcomer)).toEqual([false, false, false]);
  });

  it('uses the tier when no trust is given, so old callers keep their weights', () => {
    expect(trustOf({ tier: 'wallet' })).toBe(0.5);
    expect(trustOf({ tier: 'explorer', trust: NEWCOMER_TRUST })).toBe(NEWCOMER_TRUST);
    expect(isCounted({ wallet: 'a', tier: 'explorer' })).toBe(false);
    expect(isCounted({ wallet: 'a', tier: 'explorer', trust: NEWCOMER_TRUST })).toBe(true);
    expect(isCounted({ wallet: 'a', tier: 'explorer', trust: NEWCOMER_TRUST, ghost: true })).toBe(false);
  });
});

describe('total trust', () => {
  it('adds Seekers and traders as before', () => {
    expect(totalTrust([1, 1])).toBe(2);
    expect(totalTrust([1, 0.5, 0.5])).toBe(2);
    expect(totalTrust([0.5, 0.5, 0.5])).toBe(1.5);
    expect(totalTrust([0, 0, 1])).toBe(1);
  });

  it('lets newcomers add at most 1, however many there are', () => {
    const ten = Array.from({ length: 10 }, () => NEWCOMER_TRUST);
    expect(totalTrust(ten)).toBe(MAX_NEWCOMER_TRUST);
    expect(totalTrust(ten)).toBeLessThan(MIN_TRUST);
    expect(totalTrust([1, ...ten])).toBe(2);
    expect(totalTrust([0.5, 0.5, ...ten])).toBe(2);
    expect(totalTrust([0.5, NEWCOMER_TRUST, NEWCOMER_TRUST])).toBe(1);
  });

  it('gives the same total in any order', () => {
    const values = [0.25, 1, 0.5, 0.25, 0.25, 0.5, 0.25, 0.25];
    expect(totalTrust([...values].reverse())).toBe(totalTrust(values));
  });
});

describe('token weight with newcomers', () => {
  it('ten exchange-funded wallets weigh no more than one Seeker owner', () => {
    const wallets: ScopeWallet[] = [
      ...Array.from({ length: 10 }, (_, i): ScopeWallet => ({ wallet: `n${i}`, tier: 'explorer', trust: NEWCOMER_TRUST })),
      { wallet: 's1', tier: 'seeker' },
    ];
    const buys = [...wallets.filter((w) => w.wallet.startsWith('n')).map((w) => buy(w.wallet, 'FAKE')), buy('s1', 'REAL')];
    const ranked = rankTokens({ wallets, buys, window: '24h', now: NOW });
    expect(ranked.map((t) => [t.mint, t.weight, t.wallets.length])).toEqual([
      ['FAKE', 1, 10],
      ['REAL', 1, 1],
    ]);
  });
});
