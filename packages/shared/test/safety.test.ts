import { describe, expect, it } from 'vitest';
import { buildSafetyCard, buyGuard, COPY, isoToUnix } from '../src/index';
import type { SafetyCheckId, SafetyInput } from '../src/index';

const NOW = 1_765_500_000;
const HOUR = 3600;
const iso = (ago: number) => new Date((NOW - ago) * 1000).toISOString();

const PLAIN = { untradeable: false, canTakeBack: false, transferHook: false, transferFeePct: 0 };

type Info = NonNullable<SafetyInput['tokenInfo']>;
type PoolInput = NonNullable<SafetyInput['pool']>;

const info = (extra: Partial<Info> = {}): Info => ({
  is_honeypot: false,
  mint_authority: 'no',
  freeze_authority: 'no',
  gt_score: 80,
  developer_holding_percentage: '1.5',
  ...extra,
});
const pool = (extra: Partial<PoolInput> = {}): PoolInput => ({
  reserve_in_usd: '1200000.5',
  pool_created_at: iso(60 * 24 * HOUR),
  ...extra,
});
const input = (extra: Partial<SafetyInput> = {}): SafetyInput => ({
  now: NOW,
  tokenInfo: info(),
  pool: pool(),
  liquidityEvents: [],
  trades: { total: 100, anomalous: 0 },
  holders: { wallets: 20.5, vaults: 1 },
  powers: PLAIN,
  sale: { usd: 10, backUsd: 9.97 },
  change24h: 3.2,
  ...extra,
});
const check = (id: SafetyCheckId, extra: Partial<SafetyInput>) => {
  const found = buildSafetyCard(input(extra)).checks.find((c) => c.id === id);
  return found ? [found.level, found.text] : null;
};
const remove = (volume: string | null, ago = HOUR) => ({
  kind: 'remove',
  block_timestamp: iso(ago),
  volume_in_usd: volume,
});

describe('safety checks', () => {
  it('shows eleven green lines for a healthy token', () => {
    const card = buildSafetyCard(input());
    expect(card.checks).toHaveLength(11);
    expect(card.checks.every((c) => c.level === 'ok')).toBe(true);
    expect(card).toMatchObject({
      verdict: 'healthy',
      verdictLabel: 'Looks healthy',
      someUnavailable: false,
    });
  });

  it('selling: a live test sale answers it when CoinGecko does not know', () => {
    const tokenInfo = info({ is_honeypot: 'unknown' });
    const at = (backUsd: number) => check('honeypot', { tokenInfo, sale: { usd: 10, backUsd } });
    expect(at(9.97)).toEqual(['ok', 'You can sell it: $10 would get you about $9.97 back now']);
    expect(at(8.99)?.[0]).toBe('warn');
    expect(at(6.99)).toEqual(['risk', 'Selling loses a lot: $10 would get you only about $6.99 back']);
    expect(check('honeypot', { tokenInfo, sale: 'no_route' })).toEqual(['warn', "We couldn't find a way to sell it right now"]);
  });

  it('selling: what the token allows comes before the price', () => {
    const at = (over: Partial<typeof PLAIN>) => check('honeypot', { powers: { ...PLAIN, ...over } });
    expect(at({ untradeable: true })?.[0]).toBe('risk');
    expect(at({ canTakeBack: true })).toEqual(['risk', 'The creator can take this token out of your wallet']);
    expect(at({ transferHook: true })?.[0]).toBe('warn');
    expect(at({ transferFeePct: 5 })).toEqual(['warn', '5% is taken every time this token moves']);
    expect(at({ transferFeePct: 10 })?.[0]).toBe('risk');
    expect(check('honeypot', { tokenInfo: info({ is_honeypot: true }) })).toEqual([
      'risk',
      'Looks like a honeypot, you may not be able to sell',
    ]);
  });

  it('selling: never guesses', () => {
    const tokenInfo = info({ is_honeypot: 'unknown' });
    expect(check('honeypot', { tokenInfo, sale: null })).toBeNull();
    // The price is fine, but what the token allows could not be read.
    expect(check('honeypot', { tokenInfo, powers: null })).toBeNull();
    expect(check('honeypot', { sale: null })).toEqual(['ok', 'You can sell it (not a honeypot)']);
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

  it('every check also has a question, an answer, and a reason when it matters', () => {
    const healthy = buildSafetyCard(input()).checks;
    expect(Object.fromEntries(healthy.map((c) => [c.label, c.value]))).toEqual({
      'Sell $10 now': '$9.97 back',
      'Can more be made?': 'No',
      'Can it be frozen?': 'No',
      'Biggest wallets hold': '21%',
      'Money to trade with': '$1.2M',
      'Started trading': '2 months ago',
      'Price today': '+3.2%',
      'GeckoTerminal score': '80 of 100',
      'Money pulled today': 'Nothing big',
      'Creator holds': '2%',
      'Unusual trades': '0%',
    });
    expect(healthy.every((c) => c.why === null)).toBe(true);
    const bad = buildSafetyCard(
      input({ holders: { wallets: 3.3, vaults: 61 }, tokenInfo: info({ mint_authority: 'yes' }) }),
    ).checks.filter((c) => c.level !== 'ok');
    expect(bad.map((c) => [c.value, c.why])).toEqual([
      ['Yes', 'New supply can lower the value of yours.'],
      ['3%, plus 61% in vaults', 'If they sell together, the price can drop fast.'],
    ]);
  });

  it('does not guess when an authority is null or unclear', () => {
    for (const value of [null, '', 'unknown']) {
      const tokenInfo = info({ mint_authority: value, freeze_authority: value });
      expect(check('mint_authority', { tokenInfo })).toBeNull();
      expect(check('freeze_authority', { tokenInfo })).toBeNull();
    }
  });

  it('biggest holders: judged by ordinary wallets, at 30% and 60%', () => {
    const young = pool({ pool_created_at: iso(20 * 24 * HOUR) });
    const at = (wallets: number, vaults = 0) => check('top_holders', { holders: { wallets, vaults }, pool: young });
    expect(at(29.99)?.[0]).toBe('ok');
    expect(at(30)?.[0]).toBe('warn');
    expect(at(60)?.[0]).toBe('warn');
    expect(at(72.1)).toEqual(['risk', 'The biggest wallets hold 72%']);
  });

  it('biggest holders: staking and team vaults are named, and at most a caution', () => {
    // JUP and TRUMP as measured on chain on 12 Dec 2026.
    expect(check('top_holders', { holders: { wallets: 3.3, vaults: 60 } })).toEqual([
      'warn',
      'The biggest wallets hold 3%. Another 60% sits in staking, locked or team vaults',
    ]);
    expect(check('top_holders', { holders: { wallets: 20, vaults: 40 } })?.[0]).toBe('ok');
  });

  it('biggest holders: a caution instead of red only for an old token with deep liquidity', () => {
    const at = (over: Partial<PoolInput>) =>
      check('top_holders', { holders: { wallets: 80, vaults: 0 }, pool: pool(over) })?.[0];
    expect(at({})).toBe('warn');
    expect(at({ reserve_in_usd: '250000' })).toBe('risk');
    expect(at({ pool_created_at: iso(30 * 24 * HOUR) })).toBe('risk');
    expect(at({ pool_created_at: null })).toBe('risk');
    expect(check('top_holders', { holders: null })).toBeNull();
  });

  it('price move: doubled, halved, crashed', () => {
    const at = (change24h: number | null) => check('price_move', { change24h });
    expect(at(99.9)?.[0]).toBe('ok');
    expect(at(411.4)).toEqual(['warn', 'The price jumped 411% in a day']);
    expect(at(-49.9)?.[0]).toBe('ok');
    expect(at(-50)?.[0]).toBe('warn');
    expect(at(-85)).toEqual(['risk', 'The price fell 85% in a day']);
    expect(at(null)).toBeNull();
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
  it('stays healthy with one amber', () => {
    expect(buildSafetyCard(input({ tokenInfo: info({ gt_score: 50 }) })).verdict).toBe('healthy');
  });

  it('is careful with two ambers', () => {
    const card = buildSafetyCard(input({ tokenInfo: info({ mint_authority: 'yes', gt_score: 50 }) }));
    expect([card.verdict, card.verdictLabel]).toEqual(['careful', 'Be careful']);
  });

  it('never calls a token healthy on the day its price doubles', () => {
    expect(buildSafetyCard(input({ change24h: 400 })).verdict).toBe('careful');
  });

  it('is red with any red', () => {
    const card = buildSafetyCard(input({ tokenInfo: info({ freeze_authority: 'yes' }) }));
    expect([card.verdict, card.verdictLabel]).toEqual(['red', 'Red flags']);
  });

  it('skips missing fields and says so', () => {
    const card = buildSafetyCard(input({ tokenInfo: null, trades: null, holders: null, sale: null, change24h: null }));
    expect(card.checks.map((c) => c.id)).toEqual(['liquidity', 'pool_age', 'liquidity_pull']);
    expect(card.someUnavailable).toBe(true);
    expect(COPY.safety.someUnavailable).toBe('Some checks unavailable');
  });

  it('never calls a token healthy when ten accounts hold most of it', () => {
    const at = (wallets: number, vaults: number) => buildSafetyCard(input({ holders: { wallets, vaults } })).verdict;
    // JUP, then TRUMP and MELANIA, as measured on chain on 12 Dec 2026.
    expect([at(3.3, 61), at(20, 67.6), at(6.9, 73)]).toEqual(['healthy', 'careful', 'careful']);
  });

  it('never calls a token healthy when a main check is missing', () => {
    const missing: Partial<SafetyInput>[] = [
      { holders: null },
      { pool: null },
      { tokenInfo: info({ mint_authority: null }) },
      { tokenInfo: info({ freeze_authority: null }) },
    ];
    for (const extra of missing) expect(buildSafetyCard(input(extra)).verdict).toBe('careful');
    expect(buildSafetyCard(input({ trades: null, sale: null })).verdict).toBe('healthy');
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
