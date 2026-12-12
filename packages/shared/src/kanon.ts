import { cellToParent, getResolution, isValidCell } from 'h3-js';
import { cellHeat, groupCells, normalise } from './heat';
import type { CellGroup, TokenGroup, TrendLabel } from './heat';
import { K_ANON } from './limits';

export type RollupResolution = 4 | 5 | 6;

/** Safe to send to the app: counts only, no wallet ids, no raw heat. */
export interface PublicCell {
  cell: string;
  people: number;
  buyers: number;
  /** 0..1 against the visible cells, 2 decimals. */
  intensity: number;
}

/** Safe to send to the app: counts only, no wallet ids, no exact times. */
export interface PublicToken {
  mint: string;
  buyers: number;
  weight: number;
  trend: TrendLabel | null;
}

/** Merges cells into their parents. Always roll up before the k filter. */
export function rollupCells(groups: readonly CellGroup[], resolution: RollupResolution): CellGroup[] {
  return groupCells(
    groups.flatMap((group) => {
      if (!isValidCell(group.cell) || getResolution(group.cell) < resolution) {
        throw new RangeError(`Cannot roll up this cell to resolution ${resolution}`);
      }
      const cell = cellToParent(group.cell, resolution);
      return group.members.map((member) => ({ cell, member }));
    }),
  );
}

/** Keeps cells with at least K_ANON distinct wallets, and drops the wallet ids. */
export function kFilterCells(groups: readonly CellGroup[]): PublicCell[] {
  const visible = groups
    .map((g) => ({
      cell: g.cell,
      heat: cellHeat(g),
      people: new Set(g.members.map((m) => m.wallet)).size,
      buyers: new Set(g.members.filter((m) => m.heat > 0).map((m) => m.wallet)).size,
    }))
    .filter((c) => c.people >= K_ANON);
  const intensity = normalise(visible.map((c) => c.heat));
  return visible.map(({ cell, people, buyers }, i) => ({
    cell,
    people,
    buyers,
    // Rounded so the exact time of a single buy cannot be worked back.
    intensity: Math.round((intensity[i] ?? 0) * 100) / 100,
  }));
}

/** Keeps tokens bought by at least K_ANON distinct wallets, and drops the wallet ids. */
export function kFilterTokens(groups: readonly TokenGroup[]): PublicToken[] {
  return groups
    .map((g) => ({
      mint: g.mint,
      buyers: new Set(g.wallets).size,
      weight: g.weight,
      trend: g.trend,
    }))
    .filter((t) => t.buyers >= K_ANON);
}
