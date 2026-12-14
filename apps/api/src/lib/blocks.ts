import { K_ANON, MIN_TRUST, totalTrust } from '@thermal/shared';
import { cellToChildren, cellToParent, getResolution } from 'h3-js';

/** Server side only. `cell` is the finest area this wallet may be shown in; null means "somewhere". */
export interface Located {
  wallet: string;
  cell: string | null;
  /** How hard this person is to fake: 1 for a Seeker owner, a half for a trader, a quarter for a newcomer. */
  trust: number;
}

/** At least K_ANON distinct wallets, always counted together. Server side only. */
export interface Block {
  cell: string | null;
  wallets: string[];
}

const LEVELS = [7, 6, 5, 4] as const;

/** Enough people to hide in, and not all of them cheap to make up. Newcomers alone are never enough. */
const isEnough = (wallets: readonly string[], trust: ReadonlyMap<string, number>): boolean =>
  wallets.length >= K_ANON && totalTrust(wallets.map((w) => trust.get(w) ?? 0)) >= MIN_TRUST;

/**
 * Splits wallets into blocks that do not overlap. Each cell with enough wallets is a block; the rest
 * wait for the next larger cell, and are never counted if they stay too few.
 * If every answer is a sum of whole blocks, the difference of any two answers is too, so comparing
 * answers never isolates fewer than K_ANON wallets.
 */
export function toBlocks(people: readonly Located[]): Block[] {
  const blocks: Block[] = [];
  const loose = new Map(people.map((p) => [p.wallet, p.cell]));
  const trust = new Map(people.map((p) => [p.wallet, p.trust]));
  for (const res of LEVELS) {
    const groups = new Map<string, string[]>();
    for (const [wallet, cell] of loose) {
      if (cell === null || getResolution(cell) < res) continue;
      const parent = cellToParent(cell, res);
      const group = groups.get(parent);
      if (group) group.push(wallet);
      else groups.set(parent, [wallet]);
    }
    for (const [cell, wallets] of groups) {
      if (!isEnough(wallets, trust)) continue;
      blocks.push({ cell, wallets });
      for (const wallet of wallets) loose.delete(wallet);
    }
  }
  if (isEnough([...loose.keys()], trust)) blocks.push({ cell: null, wallets: [...loose.keys()] });
  return blocks;
}

/**
 * The same for time windows, given shortest first. A longer window keeps the blocks of the shorter ones
 * and adds new blocks, so comparing windows is safe as well.
 */
export function nestedBlocks(populations: readonly (readonly Located[])[]): Block[][] {
  const placed = new Set<string>();
  let blocks: Block[] = [];
  return populations.map((people) => {
    const fresh = toBlocks(people.filter((p) => !placed.has(p.wallet)));
    for (const block of fresh) for (const wallet of block.wallets) placed.add(wallet);
    blocks = [...blocks, ...fresh];
    return blocks;
  });
}

/** True when the block's whole area is inside the disk. Depends on the area only, never on who is in it. */
export function isInsideDisk(block: Block, disk: ReadonlySet<string>): boolean {
  return block.cell !== null && cellToChildren(block.cell, 7).every((cell) => disk.has(cell));
}
