import { describe, expect, it } from 'vitest';
import {
  countDistinctTrades,
  isoToUnix,
  NATIVE_SOL_ADDRESS,
  netBuys,
  PYUSD_MINT,
  USDC_MINT,
  USDT_MINT,
  walletTradeSchema,
  WSOL_MINT,
} from '../src/index';
import type { WalletTrade } from '../src/index';

const AT = '2026-12-11T10:00:00Z';

/** One row: `from` is what the wallet gave, `to` is what it received. */
const row = (
  from: [string, string],
  to: [string, string, string],
  extra: Partial<WalletTrade> = {},
): WalletTrade =>
  walletTradeSchema.parse({
    tx_hash: 'tx1',
    block_timestamp: AT,
    pool_address: 'pool1',
    kind: 'buy',
    from_token_address: from[0],
    from_token_amount: from[1],
    to_token_address: to[0],
    to_token_amount: to[1],
    price_to_in_usd: to[2],
    volume_in_usd: String(Number(to[1]) * Number(to[2])),
    is_anomalous: false,
    ...extra,
  });

describe('netBuys', () => {
  it('finds a simple buy', () => {
    expect(netBuys([row([USDC_MINT, '10'], ['A', '20', '0.5'])])).toEqual([
      { txHash: 'tx1', mint: 'A', amount: 20, volumeUsd: 10, pool: 'pool1', blockTs: isoToUnix(AT) },
    ]);
  });

  it('counts a row labelled "sell" when the wallet received the token', () => {
    const buys = netBuys([row([USDC_MINT, '10'], ['A', '20', '0.5'], { kind: 'sell' })]);
    expect(buys.map((b) => b.mint)).toEqual(['A']);
  });

  it('counts only the last token of a multi-hop swap', () => {
    const buys = netBuys([
      row([USDC_MINT, '50'], ['A', '100', '0.5']),
      row(['A', '99.9'], ['B', '10', '5'], { pool_address: 'pool2' }),
    ]);
    expect(buys).toHaveLength(1);
    expect(buys[0]).toMatchObject({ mint: 'B', amount: 10, volumeUsd: 50, pool: 'pool2' });
  });

  it('keeps a token when at least 1% of it stays in the wallet', () => {
    const buys = netBuys([
      row([USDC_MINT, '1000'], ['A', '1000', '1']),
      row(['A', '980'], ['B', '98', '10']),
    ]);
    expect(buys.map((b) => [b.mint, b.amount])).toEqual([
      ['A', 20],
      ['B', 98],
    ]);
  });

  it('adds up a split route where every row is under $5', () => {
    const buys = netBuys([
      row([USDC_MINT, '3'], ['A', '3', '1'], { pool_address: 'small' }),
      row([USDC_MINT, '4.4'], ['A', '4', '1.1'], { pool_address: 'large' }),
    ]);
    expect(buys).toHaveLength(1);
    expect(buys[0]).toMatchObject({ mint: 'A', amount: 7, pool: 'large' });
    expect(buys[0]!.volumeUsd).toBeCloseTo(7.4, 12);
  });

  it('counts the received token of a token-to-token swap', () => {
    const buys = netBuys([row(['A', '100'], ['B', '10', '2'])]);
    expect(buys.map((b) => b.mint)).toEqual(['B']);
  });

  it('finds nothing in a round trip', () => {
    expect(
      netBuys([row([USDC_MINT, '10'], ['A', '20', '0.5']), row(['A', '20'], [USDC_MINT, '10', '1'])]),
    ).toEqual([]);
  });

  it('finds no buy when the wallet sells into SOL or a stablecoin', () => {
    for (const base of [WSOL_MINT, NATIVE_SOL_ADDRESS, USDC_MINT, USDT_MINT, PYUSD_MINT]) {
      expect(netBuys([row(['A', '100'], [base, '10', '150'])])).toEqual([]);
    }
  });

  it('skips anomalous rows and rows that do not parse', () => {
    const good = row([USDC_MINT, '10'], ['A', '20', '0.5']);
    expect(netBuys([{ ...good, is_anomalous: true }])).toEqual([]);
    expect(netBuys([{ ...good, to_token_amount: 'abc' }])).toEqual([]);
    expect(netBuys([{ ...good, price_to_in_usd: null }])).toEqual([]);
    expect(netBuys([{ ...good, block_timestamp: 'soon' }])).toEqual([]);
    expect(netBuys([])).toEqual([]);
  });

  it('applies the $5 minimum to the whole transaction', () => {
    expect(netBuys([row([USDC_MINT, '4.99'], ['A', '4.99', '1'])])).toEqual([]);
    expect(netBuys([row([USDC_MINT, '5'], ['A', '5', '1'])])).toHaveLength(1);
  });

  it('keeps transactions apart and sorts the same way for any input order', () => {
    const rows = [
      row([USDC_MINT, '10'], ['B', '10', '1'], { tx_hash: 'tx2' }),
      row([USDC_MINT, '10'], ['A', '10', '1'], { tx_hash: 'tx1' }),
      row([USDC_MINT, '10'], ['C', '10', '1'], { tx_hash: 'tx3', block_timestamp: '2026-12-11T09:00:00Z' }),
    ];
    expect(netBuys(rows).map((b) => b.mint)).toEqual(['C', 'A', 'B']);
    expect(netBuys([...rows].reverse())).toEqual(netBuys(rows));
  });

  it('reads long decimal strings', () => {
    const buys = netBuys([
      row([WSOL_MINT, '0.1'], ['A', '20.00000000000000000000000000000000000000000000000001', '0.5']),
    ]);
    expect(buys[0]!.amount).toBeCloseTo(20, 12);
  });
});

describe('countDistinctTrades', () => {
  it('counts transactions, not rows, and skips anomalous ones', () => {
    const base = row([USDC_MINT, '10'], ['A', '20', '0.5']);
    expect(
      countDistinctTrades([
        base,
        base,
        { ...base, tx_hash: 'tx2' },
        { ...base, tx_hash: 'tx3', is_anomalous: true },
      ]),
    ).toBe(2);
  });
});
