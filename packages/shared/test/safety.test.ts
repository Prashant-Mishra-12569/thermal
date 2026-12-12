import { describe, expect, it } from 'vitest';
import { buildSafetyCard, buyGuard, COPY, isoToUnix } from '../src/index';
import type { SafetyCheckId, SafetyInput } from '../src/index';

const NOW = 1_765_500_000;
const HOUR = 3600;
const iso = (ago: number) => new Date((NOW - ago) * 1000).toISOString();

type Info = NonNullable<SafetyInput['tokenInfo']>;
type PoolInput = NonNullable<SafetyInput['pool']>;

const info = (extra: Partial<Info> = {}): Info => ({
  is_honeypot: false,
  mint_authority: 'no',
  freeze_authority: 'no',
  gt_score: 80,
  developer_holding_percentage: '1.5',
  holders: { count: 5000, distribution_percentage: { top_10: '20.5' } },
  ...extra,
});
const pool = (extra: Partial<PoolInput> = {}): PoolInput => ({
  reserve_in_usd: '1200000.5',
  pool_created_at: iso(30 * 24 * HOUR),
  ...extra,
});
const input = (extra: Partial<SafetyInput> = {}): SafetyInput => ({
  now: NOW,
  tokenInfo: info(),
  pool: pool(),
  liquidityEvents: [],
  trades: { total: 100, anomalous: 0 },
  ...extra,
});
const check = (id: SafetyCheckId, extra: Partial<SafetyInput>) => {
  const found = buildSafetyCard(input(extra)).checks.find((c) => c.id === id);
  return found ? [found.level, found.text] : null;
};
const top10 = (value: string | null) => ({
  tokenInfo: info({ holders: { count: 1, distribution_percentage: { top_10: value } } }),
});
const remove = (volume: string | null, ago = HOUR) => ({
  kind: 'remove',
  block_timestamp: iso(ago),
  volume_in_usd: volume,
});

describe('safety checks', () => {
  it('shows ten green lines for a healthy token', () => {
    const card = buildSafetyCard(input());
    expect(card.checks).toHaveLength(10);
    expect(card.checks.every((c) => c.level === 'ok')).toBe(true);
    expect(card).toMatchObject({
      verdict: 'healthy',
      verdictLabel: 'Looks healthy',
      someUnavailable: false,
    });
  });

  it('honeypot: false, unknown, true', () => {
    const at = (is_honeypot: boolean | string) => check('honeypot', { tokenInfo: info({ is_honeypot }) });
    expect(at(false)).toEqual(['ok', 'You can sell it (not a honeypot)']);
    expect(at('unknown')).toEqual(['warn', "Couldn't check selling"]);
    expect(at(true)).toEqual(['risk', 'Looks like a honeypot, you may not be able to sell']);
  });

  it('mint authority: not set, set', () => {
    const at = (mint_authority: string | null) =>
      check('mint_authority', { tokenInfo: info({ mint_authority }) });
    expect(at('no')).toEqual(['ok', 'No one can print more']);
    expect(at('yes')).toEqual(['warn', 'The creator can still print more']);
    expect(at('FMNn5sorEBbEoGQGrh7y3xSbYGt116F12FpL2VTsohiw')?.[0]).toBe('warn');
  });

  it('freeze authority: not set, set', () => {
    const at = (freeze_authority: string | null) =>
      check('freeze_authority', { tokenInfo: info({ freeze_authority }) });
    expect(at('no')).toEqual(['ok', "Can't be frozen"]);
    expect(at('yes')).toEqual(['risk', 'Your tokens could be frozen']);
  });

  it('does not guess when an authority is null or unclear', () => {
    for (const value of [null, '', 'unknown']) {
      const tokenInfo = info({ mint_authority: value, freeze_authority: value });
      expect(check('mint_authority', { tokenInfo })).toBeNull();
      expect(check('freeze_authority', { tokenInfo })).toBeNull();
    }
  });

  it('top holders: thresholds at 30% and 60%', () => {
    expect(check('top_holders', top10('29.99'))?.[0]).toBe('ok');
    expect(check('top_holders', top10('30'))?.[0]).toBe('warn');
    expect(check('top_holders', top10('60'))?.[0]).toBe('warn');
    expect(check('top_holders', top10('72.1'))).toEqual(['risk', 'Top 10 wallets hold 72%']);
  });

  it('top holders: falls back to the holder list, and only if it is complete', () => {
    const topHolders = Array.from({ length: 12 }, (_, i) => ({ rank: i + 1, percentage: '4' }));
    expect(check('top_holders', { ...top10(null), topHolders })).toEqual([
      'warn',
      'Top 10 wallets hold 40%',
    ]);
    const gap = [{ rank: 1, percentage: '4' }, { rank: 2, percentage: null }];
    expect(check('top_holders', { ...top10(null), topHolders: gap })).toBeNull();
    expect(check('top_holders', { ...top10(null), topHolders: [] })).toBeNull();
  });

  it('liquidity: thresholds at $50k and $250k', () => {
    const at = (reserve_in_usd: string) => check('liquidity', { pool: pool({ reserve_in_usd }) });
    expect(at('250001')).toEqual(['ok', '$250k available to trade']);
    expect(at('250000')?.[0]).toBe('warn');
    expect(at('50000')?.[0]).toBe('warn');
    expect(at('49999')?.[0]).toBe('risk');
    expect(at('12000')).toEqual(['risk', 'Only $12k available to trade']);
  });

  it('pool age: thresholds at 24 h and 7 days', () => {
    const at = (ago: number) => check('pool_age', { pool: pool({ pool_created_at: iso(ago) }) });
    expect(at(5 * HOUR)).toEqual(['risk', 'Started trading 5 hours ago']);
    expect(at(24 * HOUR - 1)?.[0]).toBe('risk');
    expect(at(24 * HOUR)).toEqual(['warn', 'Started trading 1 day ago']);
    expect(at(7 * 24 * HOUR)?.[0]).toBe('warn');
    expect(at(7 * 24 * HOUR + 1)?.[0]).toBe('ok');
  });

  it('GeckoTerminal score: thresholds at 40 and 70', () => {
    const at = (gt_score: number) => check('gt_score', { tokenInfo: info({ gt_score }) });
    expect(at(70)?.[0]).toBe('ok');
    expect(at(69.9)).toEqual(['warn', 'GeckoTerminal score: 69 out of 100']);
    expect(at(40)?.[0]).toBe('warn');
    expect(at(39.9)?.[0]).toBe('risk');
  });

  it('liquidity pull: biggest single removal against the pool before it', () => {
    const at = (...liquidityEvents: NonNullable<SafetyInput['liquidityEvents']>[number][]) =>
      check('liquidity_pull', { pool: pool({ reserve_in_usd: '100000' }), liquidityEvents });
    expect(at(remove('20000'))?.[0]).toBe('ok');
    expect(at(remove('30000'))?.[0]).toBe('warn');
    expect(at(remove('100000'))?.[0]).toBe('warn');
    expect(at(remove('110000'))).toEqual(['risk', 'Liquidity was pulled recently']);
    expect(at({ ...remove('900000'), kind: 'add' })?.[0]).toBe('ok');
    expect(at(remove('900000', 24 * HOUR))?.[0]).toBe('ok');
  });

  it('liquidity pull: skipped when events or the pool size cannot be read', () => {
    expect(check('liquidity_pull', { liquidityEvents: null })).toBeNull();
    expect(check('liquidity_pull', { liquidityEvents: [remove(null)] })).toBeNull();
    expect(check('liquidity_pull', { pool: pool({ reserve_in_usd: null }) })).toBeNull();
  });

  it('creator share: thresholds at 5% and 15%', () => {
    const at = (developer_holding_percentage: string) =>
      check('creator_share', { tokenInfo: info({ developer_holding_percentage }) });
    expect(at('0.2')).toEqual(['ok', 'The creator holds less than 1%']);
    expect(at('5')?.[0]).toBe('warn');
    expect(at('15')?.[0]).toBe('warn');
    expect(at('15.01')?.[0]).toBe('risk');
  });

  it('unusual trading: thresholds at 10% and 30%', () => {
    const at = (anomalous: number) => check('unusual_trading', { trades: { total: 1000, anomalous } });
    expect(at(99)?.[0]).toBe('ok');
    expect(at(100)?.[0]).toBe('warn');
    expect(at(300)?.[0]).toBe('warn');
    expect(at(301)?.[0]).toBe('risk');
    expect(check('unusual_trading', { trades: { total: 0, anomalous: 0 } })).toBeNull();
  });
});

describe('verdict', () => {
  const amberHoneypot = { is_honeypot: 'unknown' };

  it('stays healthy with one amber', () => {
    expect(buildSafetyCard(input({ tokenInfo: info(amberHoneypot) })).verdict).toBe('healthy');
  });

  it('is careful with two ambers', () => {
    const card = buildSafetyCard(input({ tokenInfo: info({ ...amberHoneypot, gt_score: 50 }) }));
    expect([card.verdict, card.verdictLabel]).toEqual(['careful', 'Be careful']);
  });

  it('is red with any red', () => {
    const card = buildSafetyCard(input({ tokenInfo: info({ freeze_authority: 'yes' }) }));
    expect([card.verdict, card.verdictLabel]).toEqual(['red', 'Red flags']);
  });

  it('skips missing fields and says so', () => {
    const card = buildSafetyCard(input({ tokenInfo: null, trades: null }));
    expect(card.checks.map((c) => c.id)).toEqual(['liquidity', 'pool_age', 'liquidity_pull']);
    expect(card.someUnavailable).toBe(true);
    expect(COPY.safety.someUnavailable).toBe('Some checks unavailable');
  });

  it('never calls a token healthy when nothing could be checked', () => {
    expect(buildSafetyCard({ now: NOW })).toEqual({
      verdict: 'careful',
      verdictLabel: 'Be careful',
      checks: [],
      someUnavailable: true,
    });
  });
});

describe('buyGuard', () => {
  it('needs a 2 s hold and a warning only for red flags', () => {
    expect(buyGuard('red')).toEqual({
      holdMs: 2000,
      buttonLabel: 'Buy anyway',
      warning: 'This token has red flags. Hold for 2 seconds to buy anyway.',
    });
    expect(buyGuard('careful')).toEqual({ holdMs: 800, buttonLabel: null, warning: null });
    expect(buyGuard('healthy').holdMs).toBe(800);
  });
});

describe('isoToUnix', () => {
  it('reads a timestamp without a zone as UTC', () => {
    expect(isoToUnix('2026-12-11T10:00:00')).toBe(isoToUnix('2026-12-11T10:00:00Z'));
    expect(isoToUnix('nope')).toBeNull();
  });
});
