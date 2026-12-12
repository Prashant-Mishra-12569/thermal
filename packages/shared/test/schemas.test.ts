import { describe, expect, it } from 'vitest';
import {
  buildSafetyCard,
  isoToUnix,
  liquidityEventsResponseSchema,
  poolResponseSchema,
  tokenInfoResponseSchema,
  topHoldersResponseSchema,
  walletTradesResponseSchema,
} from '../src/index';

// Values copied from the examples in the public CoinGecko API reference.
const tokenInfoExample = {
  data: {
    id: 'solana_8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump',
    type: 'token',
    attributes: {
      address: '8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump',
      name: 'Wojak',
      symbol: 'WOJAK',
      decimals: 6,
      gt_score: 72.74778837438193,
      gt_verified: true,
      holders: {
        count: 19901,
        distribution_percentage: { top_10: '32.9547', '11_20': '7.1417', '21_40': '9.5026', rest: '50.401' },
        last_updated: '2026-09-29T03:08:40Z',
      },
      mint_authority: 'no',
      freeze_authority: 'no',
      is_honeypot: 'unknown',
      developer_holding_percentage: '10.72',
    },
  },
};
const poolExample = {
  data: {
    attributes: {
      address: 'HUN4vy89LqLHWjqt4pLH9rhp5vDUJsAFVA5zhxRo15fV',
      name: 'ALPACAS / WBTC',
      pool_created_at: '2026-12-07T02:33:12Z',
      reserve_in_usd: '6838.7966',
    },
  },
};

describe('CoinGecko schemas', () => {
  it('feeds the documented token info shape into the safety card', () => {
    const tokenInfo = tokenInfoResponseSchema.parse(tokenInfoExample).data.attributes;
    const card = buildSafetyCard({ now: isoToUnix('2026-12-11T00:00:00Z')!, tokenInfo });
    expect(card.checks.map((c) => [c.id, c.level])).toEqual([
      ['honeypot', 'warn'],
      ['mint_authority', 'ok'],
      ['freeze_authority', 'ok'],
      ['top_holders', 'warn'],
      ['gt_score', 'ok'],
      ['creator_share', 'warn'],
    ]);
    expect([card.verdict, card.someUnavailable]).toEqual(['careful', true]);
  });

  it('feeds the documented pool shape into the safety card', () => {
    const pool = poolResponseSchema.parse(poolExample).data.attributes;
    const card = buildSafetyCard({ now: isoToUnix('2026-12-11T02:33:12Z')!, pool });
    expect(card.checks.map((c) => c.text)).toEqual([
      'Only $6.8k available to trade',
      'Started trading 4 days ago',
    ]);
  });

  it('keeps unknown fields, and turns missing or odd fields into empty values', () => {
    const { attributes } = tokenInfoResponseSchema.parse({
      data: { attributes: { gt_score: { odd: 1 }, holders: 'n/a', brand_new: 1 } },
    }).data;
    expect(attributes).toMatchObject({ gt_score: null, holders: null, brand_new: 1 });
    expect(buildSafetyCard({ now: 0, tokenInfo: attributes }).checks).toEqual([]);
  });

  it('reads top holders, liquidity events and wallet trades', () => {
    const holders = topHoldersResponseSchema.parse({
      data: { attributes: { holders: [{ rank: 1, percentage: '31.0041', label: null }] } },
    });
    expect(holders.data.attributes.holders[0]!.percentage).toBe('31.0041');

    const events = liquidityEventsResponseSchema.parse({
      data: [{ attributes: { kind: 'remove', block_timestamp: '2026-10-16T10:53:26Z', volume_in_usd: '38593.231589' } }],
      meta: { next_cursor: null },
    });
    expect(events.data[0]!.attributes.kind).toBe('remove');

    const trades = walletTradesResponseSchema.parse({ data: [], meta: { next_cursor: 'abc' } });
    expect(trades.meta?.next_cursor).toBe('abc');
  });

  it('rejects a response with the wrong overall shape', () => {
    expect(tokenInfoResponseSchema.safeParse({ error: 'x' }).success).toBe(false);
    expect(liquidityEventsResponseSchema.safeParse({ data: null }).success).toBe(false);
  });
});
