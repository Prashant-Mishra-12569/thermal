import { cellToParent, gridDisk, latLngToCell } from 'h3-js';
import { describe, expect, it } from 'vitest';
import type { BuyEvent, HeatWindow, PresentWallet } from '@thermal/shared';
import { isInsideDisk, nestedBlocks, toBlocks } from '../src/lib/blocks.js';
import { buildView, select, summarise, type CellResolution, type HeatScope } from '../src/services/heat.js';

const HOME = latLngToCell(19.07, 72.87, 7);
const at = (cell: string | null, ...wallets: string[]) => wallets.map((wallet) => ({ wallet, cell, trust: 1 }));
const shape = (people: Parameters<typeof toBlocks>[0]) =>
  toBlocks(people).map((b) => [b.cell, [...b.wallets].sort().join('')]);

const parent = cellToParent(HOME, 6);
const inParent = gridDisk(HOME, 2).filter((c) => cellToParent(c, 6) === parent && c !== HOME);
const outside = gridDisk(HOME, 2).filter((c) => cellToParent(c, 6) !== parent);

describe('toBlocks', () => {
  it('needs more than three wallets that are cheap to make', () => {
    const cheap = (...wallets: string[]) => at(HOME, ...wallets).map((p) => ({ ...p, trust: 0.5 }));
    expect(shape(cheap('a', 'b', 'c'))).toEqual([]);
    expect(shape(cheap('a', 'b', 'c', 'd'))).toEqual([[HOME, 'abcd']]);
    // One Seeker owner, or a thousand wallets without any history.
    expect(shape([...cheap('a', 'b'), ...at(HOME, 'c')])).toEqual([[HOME, 'abc']]);
    expect(shape(Array.from({ length: 1000 }, (_, i) => ({ wallet: `w${i}`, cell: HOME, trust: 0 })))).toEqual([]);
  });

  it('never lets newcomers alone make a block, however many', () => {
    const fresh = (...wallets: string[]) => at(HOME, ...wallets).map((p) => ({ ...p, trust: 0.25 }));
    const ten = 'abcdefghij'.split('');
    expect(shape(fresh(...ten))).toEqual([]);
    // With one Seeker owner, or two traders, they do.
    expect(shape([...fresh('a', 'b', 'c', 'd'), ...at(HOME, 's')])).toEqual([[HOME, 'abcds']]);
    expect(shape([...fresh('a', 'b', 'c'), ...at(HOME, 's')])).toEqual([]);
    const traders = at(HOME, 't', 'u').map((p) => ({ ...p, trust: 0.5 }));
    expect(shape([...fresh('a', 'b', 'c', 'd'), ...traders])).toEqual([[HOME, 'abcdtu']]);
    expect(shape([...fresh(...ten), ...traders.slice(0, 1)])).toEqual([]);
  });

  it('lets them count in a larger cell, where there are more people', () => {
    const cheap = at(HOME, 'a', 'b', 'c').map((p) => ({ ...p, trust: 0.5 }));
    expect(shape([...cheap, ...at(inParent[0]!, 'd')])).toEqual([[parent, 'abcd']]);
  });

  it('makes a block of 3, not of 2', () => {
    expect(shape(at(HOME, 'a', 'b', 'c'))).toEqual([[HOME, 'abc']]);
    expect(shape(at(HOME, 'a', 'b'))).toEqual([]);
    expect(shape(at(HOME, 'a', 'a', 'b'))).toEqual([]);
  });

  it('never counts one or two people left over next to a full cell', () => {
    expect(shape([...at(HOME, 'a', 'b', 'c'), ...at(inParent[0]!, 'd', 'e')])).toEqual([[HOME, 'abc']]);
  });

  it('groups people from small cells in the first larger cell that has 3', () => {
    const people = [...at(HOME, 'a', 'b', 'c'), ...at(inParent[0]!, 'd'), ...at(inParent[1]!, 'e', 'f')];
    expect(shape(people)).toEqual([
      [HOME, 'abc'],
      [parent, 'def'],
    ]);
    const far = [...at(HOME, 'a'), ...at(latLngToCell(1.35, 103.82, 7), 'b'), ...at(latLngToCell(51.5, 0, 7), 'c')];
    expect(shape(far)).toEqual([[null, 'abc']]);
  });

  it('never shows someone finer than their own area', () => {
    expect(shape([...at(parent, 'a'), ...at(HOME, 'b', 'c')])).toEqual([[parent, 'abc']]);
  });
});

it('a longer window keeps the shorter one and adds at least 3', () => {
  const hour = at(HOME, 'a', 'b', 'c');
  const [one, two, three] = nestedBlocks([hour, [...hour, ...at(HOME, 'd')], [...hour, ...at(HOME, 'd', 'e', 'f')]]);
  expect([one, two, three].map((b) => b!.flatMap((x) => x.wallets).length)).toEqual([3, 3, 6]);
});

it('a block is near only when its whole area is in the disk', () => {
  const disk = new Set(gridDisk(HOME, 2));
  const near = (cell: string | null) => isInsideDisk({ cell, wallets: [] }, disk);
  expect([HOME, outside[0]!, parent].map(near)).toEqual([true, true, true]);
  expect([cellToParent(outside[0]!, 6), cellToParent(HOME, 5), null].map(near)).toEqual([false, false, false]);
});

/** Small repeatable random generator. */
function random(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * n);
  };
}

describe('comparing any two answers', () => {
  const NOW = 1_797_000_000;
  const area = gridDisk(HOME, 4);
  const centres = gridDisk(HOME, 3);
  const windows: HeatWindow[] = ['1h', '24h', '7d'];
  const resolutions: CellResolution[] = [4, 5, 6, 7];

  const world = (seed: number) => {
    const pick = random(seed);
    const present = Array.from({ length: 10 + pick(50) }, (_, i): PresentWallet => {
      const cell = area[pick(area.length >> pick(4))]!;
      return { wallet: `w${i}`, tier: pick(2) ? 'seeker' : 'wallet', cell: pick(6) ? cell : cellToParent(cell, 6) };
    });
    const buys = present.flatMap((p) =>
      Array.from({ length: pick(4) }, (): BuyEvent => {
        const span = [3600, 86_400, 7 * 86_400][pick(3)]!;
        return { wallet: p.wallet, mint: `M${pick(3)}`, ts: NOW - pick(span) };
      }),
    );
    return buildView(present, buys, NOW);
  };

  it('never isolates fewer than 3 people, buyers or buyers of a token', () => {
    let compared = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const view = world(seed);
      const scopes: HeatScope[] = [
        { scope: 'all' },
        ...centres.map((cell) => ({ scope: 'near' as const, cell })),
        ...centres.map((cell) => ({ scope: 'near' as const, cell, wide: true })),
      ];
      const answers: Record<string, Set<string>[]> = {};
      const add = (kind: string, set: Set<string>) => {
        if (set.size) (answers[kind] ??= []).push(set);
      };
      for (const scope of scopes) {
        for (const window of windows) {
          for (const res of resolutions) {
            const s = select(view, scope, window, res);
            // Per cell too: that is what the map shows.
            const perCell = (kind: string, wallets: Set<string>) => {
              const cells = new Map<string, Set<string>>();
              for (const p of view.present) {
                if (!wallets.has(p.wallet)) continue;
                const cell = cellToParent(p.cell, res);
                cells.set(cell, (cells.get(cell) ?? new Set()).add(p.wallet));
              }
              for (const set of cells.values()) add(kind, set);
            };
            add('people', s.people);
            perCell('people', s.mapped);
            perCell('buyers', s.mappedBuyers);
            for (const [mint, set] of s.tokens) add(mint, set);
          }
        }
      }
      for (const sets of Object.values(answers)) {
        const distinct = [...new Map(sets.map((s) => [[...s].sort().join(), s])).values()];
        for (const a of distinct) {
          expect(a.size).toBeGreaterThanOrEqual(3);
          for (const b of distinct) {
            const left = [...a].filter((w) => !b.has(w)).length;
            if (left === 1 || left === 2) throw new Error(`seed ${seed}: a difference of ${left}`);
            compared++;
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(1000);
    // Seconds when idle, but slow on a busy machine.
  }, 90_000);

  it('shows the counts of exactly those wallets, and never more buyers than people', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const view = world(seed);
      for (const res of resolutions) {
        const chosen = select(view, { scope: 'all' }, '24h', res);
        const out = summarise(view, { scope: 'all' }, '24h', res);
        expect(out.cells.reduce((sum, c) => sum + c.people, 0)).toBe(chosen.mapped.size);
        expect(out.cells.reduce((sum, c) => sum + (c.buyers ?? 0), 0)).toBe(chosen.mappedBuyers.size);
        for (const c of out.cells) {
          expect(c.people).toBeGreaterThanOrEqual(3);
          if (c.buyers !== null) expect(c.buyers >= 3 && c.buyers <= c.people).toBe(true);
        }
        for (const t of out.hot) expect(t.buyers).toBe(chosen.tokens.get(t.mint)!.size);
      }
    }
  });
});
