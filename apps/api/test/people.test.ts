import { describe, expect, it } from 'vitest';
import { collapse, groupPeople, renameHolders, renamePaid, type Identity, type PresentIdentity } from '../src/services/people.js';
import { createWallet } from './helpers/wallet.js';

const addr = () => createWallet().address;
const id = (o: Partial<Identity> = {}): Identity => ({ wallet: addr(), tier: 'wallet', funder: null, funderKind: null, ...o });

describe('groupPeople', () => {
  it('scores each wallet by its strongest check, never a sum', () => {
    const seeker = id({ tier: 'seeker', funder: addr(), funderKind: 'exchange' });
    const trader = id({ tier: 'wallet' });
    const newcomer = id({ tier: 'explorer', funder: addr(), funderKind: 'exchange' });
    const stranger = id({ tier: 'explorer', funder: addr(), funderKind: 'personal' });
    const people = groupPeople([seeker, trader, newcomer, stranger]);
    expect(people.get(seeker.wallet)!.trust).toBe(1);
    expect(people.get(trader.wallet)!.trust).toBe(0.5);
    expect(people.get(newcomer.wallet)!.trust).toBe(0.25);
    expect(people.get(stranger.wallet)!.trust).toBe(0);
    expect(new Set([...people.values()].map((p) => p.id)).size).toBe(4);
  });

  it('makes ten wallets filled from one personal wallet one person, as strong as the best of them', () => {
    const me = addr();
    const mine = Array.from({ length: 10 }, (_, i) => id({ tier: i === 3 ? 'seeker' : 'wallet', funder: me, funderKind: 'personal' }));
    const people = groupPeople(mine);
    expect(new Set([...people.values()].map((p) => p.id)).size).toBe(1);
    expect([...people.values()].every((p) => p.trust === 1)).toBe(true);
    // The id is the smallest wallet, so it never depends on the order.
    expect(groupPeople([...mine].reverse()).get(mine[0]!.wallet)).toEqual(people.get(mine[0]!.wallet));
  });

  it('follows chains: a wallet that funded one that funded another', () => {
    const a = id({ tier: 'seeker' });
    const b = id({ funder: a.wallet, funderKind: 'personal' });
    const c = id({ tier: 'explorer', funder: b.wallet, funderKind: 'unclear' });
    const people = groupPeople([c, b, a]);
    expect(new Set([...people.values()].map((p) => p.id)).size).toBe(1);
    expect(people.get(c.wallet)!.trust).toBe(1);
  });

  it('keeps apart wallets funded by the same exchange or an unclear address', () => {
    const exchange = addr();
    const busy = addr();
    const list = [
      ...Array.from({ length: 3 }, () => id({ funder: exchange, funderKind: 'exchange' })),
      ...Array.from({ length: 3 }, () => id({ funder: busy, funderKind: 'unclear' })),
    ];
    expect(new Set([...groupPeople(list).values()].map((p) => p.id)).size).toBe(6);
  });
});

describe('collapse', () => {
  it('puts each person at their latest check-in and renames their trades', () => {
    const me = addr();
    const [cellA, cellB] = ['872830828ffffff', '87283082affffff'];
    const rows: PresentIdentity[] = [
      { ...id({ tier: 'seeker', funder: me, funderKind: 'personal' }), cell: cellA, updatedAt: 100 },
      { ...id({ tier: 'wallet', funder: me, funderKind: 'personal' }), cell: cellB, updatedAt: 200 },
      { ...id({ tier: 'wallet' }), cell: cellA, updatedAt: 150 },
    ];
    const { present, rename } = collapse(rows);
    expect(present).toHaveLength(2);
    const person = present.find((p) => p.wallet === rename(rows[0]!.wallet))!;
    expect(person).toMatchObject({ tier: 'seeker', cell: cellB, trust: 1 });
    expect(rename(rows[1]!.wallet)).toBe(person.wallet);
    expect(rename('someone-else')).toBe('someone-else');

    const mint = addr();
    const holders = renameHolders(new Map([[mint, new Map([[rows[0]!.wallet, false], [rows[1]!.wallet, true]])]]), rename);
    expect(holders.get(mint)).toEqual(new Map([[person.wallet, true]]));
    const paid = renamePaid(
      new Map([[mint, new Map([[rows[0]!.wallet, { usd: 5, amount: 10 }], [rows[1]!.wallet, { usd: 7, amount: 4 }]])]]),
      rename,
    );
    expect(paid.get(mint)).toEqual(new Map([[person.wallet, { usd: 12, amount: 14 }]]));
  });
});
