import { COPY } from './copy';
import { MAX_NEWCOMER_TRUST, NEWCOMER_TRUST } from './limits';
import { compareText } from './parse';

export type Tier = 'seeker' | 'wallet' | 'explorer';
export type HeatWindow = '1h' | '24h' | '7d';
export type TrendLabel = typeof COPY.trend.up | typeof COPY.trend.down;

const HOUR = 3600;
const WINDOW_SECONDS: Record<HeatWindow, number> = { '1h': HOUR, '24h': 24 * HOUR, '7d': 168 * HOUR };
const TAU_SECONDS: Record<HeatWindow, number> = { '1h': 2 * HOUR, '24h': 2 * HOUR, '7d': 24 * HOUR };
const TIER_WEIGHT: Record<Tier, number> = { seeker: 1, wallet: 0.5, explorer: 0 };

/** A wallet in the chosen scope. Server side only. */
export interface ScopeWallet {
  wallet: string;
  tier: Tier;
  ghost?: boolean;
  /** How hard this person is to fake, 0 to 1. Without it, the tier decides. */
  trust?: number;
}

export interface PresentWallet extends ScopeWallet {
  /** H3 cell of the last check-in. */
  cell: string;
}

/** A qualifying buy (see netBuys). `ts` is unix seconds. */
export interface BuyEvent {
  wallet: string;
  mint: string;
  ts: number;
}

/** One counted wallet inside a cell. `heat` is 0 when it bought nothing. Server side only. */
export interface CellMember {
  wallet: string;
  heat: number;
}

/** Holds wallet ids: pass through kFilterCells before it leaves the server. */
export interface CellGroup {
  cell: string;
  members: CellMember[];
}

/** Holds wallet ids: pass through kFilterTokens before it leaves the server. */
export interface TokenGroup {
  mint: string;
  wallets: string[];
  weight: number;
  trend: TrendLabel | null;
}

export function windowSeconds(window: HeatWindow): number {
  return WINDOW_SECONDS[window];
}

/** The start is exclusive: a buy exactly one window old no longer counts. */
export function isInWindow(ts: number, window: HeatWindow, now: number): boolean {
  return ts > now - WINDOW_SECONDS[window];
}

export function tierWeight(tier: Tier): number {
  return TIER_WEIGHT[tier];
}

/**
 * How hard one wallet is to fake: the best check it passes, never a sum. A Seeker Genesis Token 1, a real trading
 * history 0.5, a first SOL from an exchange 0.25, else 0.
 */
export function trustScore(tier: Tier, fundedByExchange: boolean): number {
  return Math.max(tierWeight(tier), fundedByExchange ? NEWCOMER_TRUST : 0);
}

/** A wallet that counts, but less than one with a trading history. */
export function isNewcomer(trust: number): boolean {
  return trust > 0 && trust < TIER_WEIGHT.wallet;
}

export function trustOf(w: Pick<ScopeWallet, 'tier' | 'trust'>): number {
  return w.trust ?? tierWeight(w.tier);
}

/** Sum of trust where newcomers together add at most MAX_NEWCOMER_TRUST. Same total whatever the input order. */
export function totalTrust(values: Iterable<number>): number {
  const all = [...values].filter((v) => Number.isFinite(v) && v > 0);
  const newcomers = Math.min(MAX_NEWCOMER_TRUST, stableSum(all.filter(isNewcomer)));
  return stableSum(all.filter((v) => !isNewcomer(v))) + newcomers;
}

/** exp(-age/τ). A slightly future timestamp counts as age 0. */
export function recency(ageSec: number, window: HeatWindow): number {
  return Math.exp(-Math.max(0, ageSec) / TAU_SECONDS[window]);
}

/** Not a ghost, and in a tier that counts. */
export function isCounted(w: ScopeWallet): boolean {
  return w.ghost !== true && trustOf(w) > 0;
}

/** Same total whatever the input order. */
function stableSum(values: readonly number[]): number {
  return [...values].sort((a, b) => a - b).reduce((sum, v) => sum + v, 0);
}

export function cellHeat(group: CellGroup): number {
  return stableSum(group.members.map((m) => m.heat));
}

/** Merges members by cell (one entry per wallet), hottest first, ties by cell id. */
export function groupCells(entries: Iterable<{ cell: string; member: CellMember }>): CellGroup[] {
  const cells = new Map<string, Map<string, number>>();
  for (const { cell, member } of entries) {
    const members = cells.get(cell) ?? new Map<string, number>();
    members.set(member.wallet, Math.max(members.get(member.wallet) ?? 0, member.heat));
    cells.set(cell, members);
  }
  return [...cells]
    .map(([cell, members]) => ({
      cell,
      members: [...members]
        .map(([wallet, heat]) => ({ wallet, heat }))
        .sort((a, b) => compareText(a.wallet, b.wallet)),
    }))
    .sort((a, b) => cellHeat(b) - cellHeat(a) || compareText(a.cell, b.cell));
}

/** Groups counted wallets by cell, with each wallet's heat from its latest buy in the window. */
export function computeCellHeat(input: {
  present: readonly PresentWallet[];
  buys: readonly Pick<BuyEvent, 'wallet' | 'ts'>[];
  window: HeatWindow;
  now: number;
}): CellGroup[] {
  const { present, buys, window, now } = input;

  const lastBuy = new Map<string, number>();
  for (const buy of buys) {
    if (!isInWindow(buy.ts, window, now)) continue;
    lastBuy.set(buy.wallet, Math.max(lastBuy.get(buy.wallet) ?? buy.ts, buy.ts));
  }

  return groupCells(
    present.filter(isCounted).map((p) => {
      const ts = lastBuy.get(p.wallet);
      const heat = ts === undefined ? 0 : trustOf(p) * recency(now - ts, window);
      return { cell: p.cell, member: { wallet: p.wallet, heat } };
    }),
  );
}

/** 95th percentile, linear between ranks. 0 for an empty list. */
export function percentile95(values: readonly number[]): number {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * 0.95;
  const low = sorted[Math.floor(pos)] ?? 0;
  const high = sorted[Math.ceil(pos)] ?? low;
  return low + (high - low) * (pos - Math.floor(pos));
}

/** Scales to 0..1 against the p95 of the same list; values above it become 1. */
export function normalise(values: readonly number[]): number[] {
  const clean = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  // When almost every cell is cold the p95 is 0: fall back to the maximum.
  const top = percentile95(clean) || clean.reduce((max, v) => Math.max(max, v), 0);
  return clean.map((v) => (top > 0 ? Math.min(1, v / top) : 0));
}

/** More than +30% is up, less than -30% is down. Whole-number maths, so exactly 30% has no label. */
export function trendLabel(firstHalfBuyers: number, lastHalfBuyers: number): TrendLabel | null {
  const change = 10 * (lastHalfBuyers - firstHalfBuyers);
  const limit = 3 * firstHalfBuyers;
  if (change > limit) return COPY.trend.up;
  if (change < -limit) return COPY.trend.down;
  return null;
}

/** Tokens bought by counted wallets: weight desc, then buyers desc, then mint. */
export function rankTokens(input: {
  wallets: readonly ScopeWallet[];
  buys: readonly BuyEvent[];
  window: HeatWindow;
  now: number;
}): TokenGroup[] {
  const { wallets, buys, window, now } = input;
  const weights = new Map(
    wallets.filter(isCounted).map((w) => [w.wallet, trustOf(w)] as const),
  );
  const middle = now - WINDOW_SECONDS[window] / 2;

  const tokens = new Map<string, { all: Set<string>; first: Set<string>; last: Set<string> }>();
  for (const buy of buys) {
    if (!weights.has(buy.wallet) || !isInWindow(buy.ts, window, now)) continue;
    const token = tokens.get(buy.mint) ?? { all: new Set(), first: new Set(), last: new Set() };
    token.all.add(buy.wallet);
    (buy.ts > middle ? token.last : token.first).add(buy.wallet);
    tokens.set(buy.mint, token);
  }

  return [...tokens]
    .map(([mint, t]) => ({
      mint,
      wallets: [...t.all].sort(compareText),
      weight: totalTrust([...t.all].map((w) => weights.get(w) ?? 0)),
      trend: trendLabel(t.first.size, t.last.size),
    }))
    .sort(
      (a, b) =>
        b.weight - a.weight || b.wallets.length - a.wallets.length || compareText(a.mint, b.mint),
    );
}
