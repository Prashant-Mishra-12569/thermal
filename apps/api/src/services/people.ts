import { compareText, trustScore, type BuyEvent, type PresentWallet, type Tier } from '@thermal/shared';
import type { Holders, Paid } from '../db/holdings.js';

/**
 * Who sent a wallet its first SOL.
 * - `exchange`: an address that made 1,000 or more transactions in the last 24 hours, as exchanges do. Thousands of
 *   people share it, so it says nothing about who is behind the wallet.
 * - `personal`: an address with fewer than 1,000 transactions ever. Wallets it funded belong to one person.
 * - `unclear`: anything else, such as a program account or a busy wallet that is not busy now.
 * - `unknown`: the wallet has too much history to find its first SOL.
 */
export type FunderKind = 'exchange' | 'personal' | 'unclear' | 'unknown';

/** Server side only. */
export interface Identity {
  wallet: string;
  tier: Tier;
  funder: string | null;
  funderKind: FunderKind | null;
}

export interface Person {
  /** The smallest wallet address in the group. Server side only, like every wallet id. */
  id: string;
  trust: number;
}

/**
 * Wallets one person most likely controls count as one person:
 * - their first SOL came from the same personal wallet, or
 * - one of them sent another its first SOL.
 * A group is as hard to fake as its strongest wallet: the scores are never added up.
 */
export function groupPeople(identities: readonly Identity[]): Map<string, Person> {
  const parent = new Map(identities.map((i) => [i.wallet, i.wallet]));
  const find = (w: string): string => {
    let root = w;
    while (parent.get(root) !== root) root = parent.get(root)!;
    // Shorten the path for the next time.
    for (let x = w; x !== root; ) {
      const next = parent.get(x)!;
      parent.set(x, root);
      x = next;
    }
    return root;
  };
  const join = (a: string, b: string) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra === rb) return;
    if (compareText(ra, rb) < 0) parent.set(rb, ra);
    else parent.set(ra, rb);
  };

  const byFunder = new Map<string, string>();
  for (const { wallet, funder, funderKind } of identities) {
    if (!funder) continue;
    // One of our own people funded this wallet, however busy that wallet is.
    if (parent.has(funder)) join(wallet, funder);
    if (funderKind !== 'personal') continue;
    const first = byFunder.get(funder);
    if (first) join(first, wallet);
    else byFunder.set(funder, wallet);
  }

  const trust = new Map<string, number>();
  for (const i of identities) {
    const root = find(i.wallet);
    trust.set(root, Math.max(trust.get(root) ?? 0, trustScore(i.tier, i.funderKind === 'exchange')));
  }
  return new Map(identities.map((i) => [i.wallet, { id: find(i.wallet), trust: trust.get(find(i.wallet)) ?? 0 }]));
}

export interface PresentIdentity extends Identity {
  cell: string;
  /** Unix seconds of the last check-in. */
  updatedAt: number;
}

/** One entry per person, and every wallet id replaced by its person's. Wallets not in `people` stay as they are. */
export interface Collapsed {
  present: PresentWallet[];
  rename: (wallet: string) => string;
}

/** Each person is where their latest check-in was. Their tier is that of their strongest wallet. */
export function collapse(rows: readonly PresentIdentity[]): Collapsed {
  const people = groupPeople(rows);
  const best = new Map<string, PresentIdentity>();
  const strength = (r: PresentIdentity) => trustScore(r.tier, r.funderKind === 'exchange');
  const latest = new Map<string, PresentIdentity>();
  for (const row of rows) {
    const { id } = people.get(row.wallet)!;
    const top = best.get(id);
    if (!top || strength(row) > strength(top)) best.set(id, row);
    const last = latest.get(id);
    if (!last || row.updatedAt > last.updatedAt || (row.updatedAt === last.updatedAt && compareText(row.wallet, last.wallet) < 0)) {
      latest.set(id, row);
    }
  }
  const present = [...latest].map(([id, row]): PresentWallet => ({
    wallet: id,
    tier: best.get(id)!.tier,
    cell: row.cell,
    trust: people.get(row.wallet)!.trust,
  }));
  return { present, rename: (wallet) => people.get(wallet)?.id ?? wallet };
}

export function renameEvents(events: readonly BuyEvent[], rename: (wallet: string) => string): BuyEvent[] {
  return events.map((e) => ({ ...e, wallet: rename(e.wallet) }));
}

/** A person still holds a token when any of their wallets does, and was checked when any of them was. */
export function renameHolders(holders: Holders, rename: (wallet: string) => string): Holders {
  return new Map(
    [...holders].map(([mint, byWallet]) => {
      const merged = new Map<string, boolean>();
      for (const [wallet, holds] of byWallet) {
        const id = rename(wallet);
        merged.set(id, (merged.get(id) ?? false) || holds);
      }
      return [mint, merged] as const;
    }),
  );
}

/** What one person paid for a token: the sum over their wallets. */
export function renamePaid(paid: Paid, rename: (wallet: string) => string): Paid {
  return new Map(
    [...paid].map(([mint, byWallet]) => {
      const merged = new Map<string, { usd: number; amount: number }>();
      for (const [wallet, { usd, amount }] of byWallet) {
        const id = rename(wallet);
        const sum = merged.get(id) ?? { usd: 0, amount: 0 };
        merged.set(id, { usd: sum.usd + usd, amount: sum.amount + amount });
      }
      return [mint, merged] as const;
    }),
  );
}
