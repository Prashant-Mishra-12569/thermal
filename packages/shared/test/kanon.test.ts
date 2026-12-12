import { cellToParent, getResolution, gridDisk, latLngToCell } from 'h3-js';
import { describe, expect, it } from 'vitest';
import { computeCellHeat, kFilterCells, kFilterTokens, rankTokens, rollupCells } from '../src/index';
import type { BuyEvent, CellGroup, PresentWallet } from '../src/index';

const NOW = 1_765_500_000;
const HOME = latLngToCell(19.07, 72.87, 7);
const FAR = latLngToCell(1.35, 103.82, 7);

const group = (cell: string, wallets: string[], heat = 1): CellGroup => ({
  cell,
  members: wallets.map((wallet) => ({ wallet, heat })),
});
const person = (wallet: string, cell: string): PresentWallet => ({ wallet, cell, tier: 'seeker' });
const buy = (wallet: string, mint = 'M1', ago = 60): BuyEvent => ({ wallet, mint, ts: NOW - ago });

/** Same pipeline for every scope: only the list of wallets changes. */
const publish = (wallets: PresentWallet[], buys: BuyEvent[]) => ({
  cells: kFilterCells(computeCellHeat({ present: wallets, buys, window: '24h', now: NOW })),
  tokens: kFilterTokens(rankTokens({ wallets, buys, window: '24h', now: NOW })),
});

describe('k-anonymity', () => {
  it('hides cells with fewer than 3 wallets', () => {
    expect(kFilterCells([group(HOME, ['a', 'b'])])).toEqual([]);
  });

  it('hides tokens with fewer than 3 buyers', () => {
    expect(kFilterTokens([{ mint: 'M1', wallets: ['a', 'b'], weight: 2, trend: null }])).toEqual([]);
  });

  it('shows cells and tokens with exactly 3', () => {
    expect(kFilterCells([group(HOME, ['a', 'b', 'c'])])).toEqual([
      { cell: HOME, people: 3, buyers: 3, intensity: 1 },
    ]);
    expect(kFilterTokens([{ mint: 'M1', wallets: ['a', 'b', 'c'], weight: 3, trend: null }])).toEqual([
      { mint: 'M1', buyers: 3, weight: 3, trend: null },
    ]);
  });

  it('counts distinct wallets, not trades or rows', () => {
    const out = publish(
      [person('a', HOME), person('b', HOME)],
      [buy('a'), buy('a', 'M1', 90), buy('b'), buy('b', 'M1', 120)],
    );
    expect(out).toEqual({ cells: [], tokens: [] });
    expect(kFilterCells([group(HOME, ['a', 'a', 'b'])])).toEqual([]);
    expect(kFilterTokens([{ mint: 'M1', wallets: ['a', 'a', 'b'], weight: 2, trend: null }])).toEqual([]);
  });

  it('applies the same rule to a room spread over the world', () => {
    const room = [person('a', HOME), person('b', FAR), person('c', FAR)];
    const two = publish(room, [buy('a'), buy('b')]);
    expect(two).toEqual({ cells: [], tokens: [] });
    const three = publish(room, [buy('a'), buy('b'), buy('c')]);
    expect(three.cells).toEqual([]);
    expect(three.tokens.map((t) => [t.mint, t.buyers])).toEqual([['M1', 3]]);
  });

  it('applies the same rule to the global scope', () => {
    const all = [
      ...['a', 'b', 'c'].map((w) => person(w, HOME)),
      ...['d', 'e'].map((w) => person(w, FAR)),
    ];
    const out = publish(all, [buy('a', 'RARE'), buy('d', 'RARE'), ...all.map((p) => buy(p.wallet))]);
    expect(out.cells.map((c) => c.cell)).toEqual([HOME]);
    expect(out.tokens.map((t) => t.mint)).toEqual(['M1']);
  });

  it('never outputs wallet ids, raw heat or exact times', () => {
    const wallets = ['WalletOne', 'WalletTwo', 'WalletThree'];
    const out = publish(wallets.map((w) => person(w, HOME)), wallets.map((w) => buy(w)));
    const json = JSON.stringify(out);
    for (const w of wallets) expect(json).not.toContain(w);
    expect(Object.keys(out.cells[0]!).sort()).toEqual(['buyers', 'cell', 'intensity', 'people']);
    expect(Object.keys(out.tokens[0]!).sort()).toEqual(['buyers', 'mint', 'trend', 'weight']);
  });

  it('does not let hidden cells affect the intensity of visible ones', () => {
    const visible = group(HOME, ['a', 'b', 'c'], 0.1);
    expect(kFilterCells([group(FAR, ['d'], 99), visible])).toEqual(kFilterCells([visible]));
  });
});

describe('rollupCells', () => {
  it('merges res 7 cells so a spread-out group becomes visible', () => {
    const parent = cellToParent(HOME, 6);
    const siblings = gridDisk(HOME, 1).filter((c) => cellToParent(c, 6) === parent).slice(0, 3);
    expect(siblings).toHaveLength(3);
    const groups = siblings.map((c, i) => group(c, [`w${i}`]));
    expect(kFilterCells(groups)).toEqual([]);
    expect(kFilterCells(rollupCells(groups, 6))).toEqual([
      { cell: parent, people: 3, buyers: 3, intensity: 1 },
    ]);
  });

  it('rolls up to res 5 and 4 and counts a wallet once', () => {
    const groups = [group(HOME, ['a', 'b']), group(gridDisk(HOME, 1)[1]!, ['a'])];
    for (const res of [5, 4] as const) {
      const out = rollupCells(groups, res);
      expect(out.every((g) => getResolution(g.cell) === res)).toBe(true);
      expect(new Set(out.flatMap((g) => g.members.map((m) => m.wallet))).size).toBe(2);
      expect(kFilterCells(out)).toEqual([]);
    }
  });

  it('rejects an invalid cell or one that is already coarser', () => {
    expect(() => rollupCells([group('nope', ['a'])], 6)).toThrow(RangeError);
    expect(() => rollupCells([group(cellToParent(HOME, 4), ['a'])], 6)).toThrow(RangeError);
  });
});
