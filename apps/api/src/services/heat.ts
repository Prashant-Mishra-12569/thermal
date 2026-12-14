import {
  computeCellHeat,
  isExcludedMint,
  isInWindow,
  isParked,
  K_ANON,
  kFilterCells,
  kFilterTokens,
  rankTokens,
  rollupCells,
  trustOf,
  windowSeconds,
  WSOL_MINT,
  type BuyEvent,
  type HeatWindow,
  type PresentWallet,
  type ScopeWallet,
  type TrendLabel,
} from '@thermal/shared';
import { cellToParent, getResolution, gridDisk } from 'h3-js';
import { loadHolders, loadPaid, type Holders, type Paid } from '../db/holdings.js';
import { listPresent } from '../db/presence.js';
import { loadSample, type Sample } from '../db/pulse.js';
import { loadRoomPeople, type RoomPeople } from '../db/rooms.js';
import { listSells } from '../db/sells.js';
import { listBuys } from '../db/trades.js';
import type { MapLock } from '../db/map.js';
import type { Db } from '../db/types.js';
import { isInsideDisk, nestedBlocks, toBlocks, type Block, type Located } from '../lib/blocks.js';
import { TtlCache } from '../lib/cache.js';
import { HOLDING_MAX_AGE } from '../jobs/holdings.js';
import type { MarketService, TokenDetails } from './market.js';
import { collapse, renameEvents, renameHolders, renamePaid } from './people.js';

const CACHE_MS = 60_000;
const TOP_CACHE_MS = 5 * 60_000;
const MAX_HOT = 20;
/** Looked up as well, to fill the places of those left out. */
const SPARE = 10;
/** In each direction. */
const MOVES = 6;
const TOP_HOT = 3;
const NEAR_RINGS = 2;
/** With this share of the buyers checked, the answer is good enough. New buyers join all the time. */
const ENOUGH_CHECKED = 0.9;
/** Thermal's own people fill "All Seekers" as soon as they have this many tokens to show. */
const ENOUGH_HOT = 5;
export const PRESENCE_TTL = 24 * 3600;
/** Window edges move in steps, so watching a count drop does not give the exact time of a buy. */
const CLOCK_STEP = 600;
/** Shortest first, as nestedBlocks needs. */
const WINDOWS = ['1h', '24h', '7d'] as const satisfies readonly HeatWindow[];

export type CellResolution = 4 | 5 | 6 | 7;
/** `wide` looks at the whole region (about 60 km) instead of the rings around the cell. */
export type HeatScope = { scope: 'all' } | { scope: 'near'; cell: string; wide?: boolean };

export interface HeatCell {
  id: string;
  /** 0 to 1, in steps of 0.1. 0 also when fewer than 3 people bought. */
  h: number;
  people: number;
  /** Null when fewer than 3. */
  buyers: number | null;
}

export interface HotToken extends TokenDetails {
  mint: string;
  buyers: number;
  /** How many of them still have it. 'few' is fewer than 3. Null when not all of them were checked lately. */
  holding: number | 'few' | null;
  trend: TrendLabel | null;
}

/** Whose buys a list shows: people on Thermal, or a sample of Seeker owners' public trades. Never both. */
export type HeatSource = 'community' | 'seeker-sample';

export interface HeatResult {
  source: HeatSource;
  /** Wallets in the sample. Only with source 'seeker-sample'; `cells` is empty and `people` null then. */
  sampleSize?: number;
  cells: HeatCell[];
  hot: HotToken[];
  /** Null when fewer than 3. */
  people: number | null;
  /** What the answer covers. 'region' when it was too quiet nearby. */
  area: 'near' | 'region' | 'all' | 'room';
  /** Unix seconds. For the sample: when trades were last read. */
  updatedAt: number;
  /** Only people who share their area see the map. When set, `cells` and the nearby list are empty. */
  locked?: { reason: MapLock; until: number | null };
}

export function zoomToResolution(zoom: number): CellResolution {
  const z = Math.floor(zoom);
  return z <= 5 ? 4 : z <= 8 ? 5 : z <= 10 ? 6 : 7;
}

type ByWindow = Record<HeatWindow, Block[]>;

/** Everyone present and what they bought, split into blocks. Holds wallet ids: never put it in a response. */
export interface HeatView {
  asOf: number;
  present: PresentWallet[];
  buys: BuyEvent[];
  people: Block[];
  /** Wallets that bought anything. */
  buyers: ByWindow;
  /** Buyers per token, only for tokens with at least K_ANON buyers. */
  tokens: Map<string, ByWindow>;
  holders: Holders;
}

/** Where a wallet is counted, and how hard it is to fake. */
type Standing = Omit<Located, 'wallet'>;
type Standings = ReadonlyMap<string, Standing>;
const STRANGER: Standing = { cell: null, trust: 0 };

function splitByWindow(buys: readonly BuyEvent[], standings: Standings, asOf: number): ByWindow {
  const populations = WINDOWS.map((window): Located[] => {
    const wallets = new Set(buys.filter((b) => isInWindow(b.ts, window, asOf)).map((b) => b.wallet));
    return [...wallets].map((wallet) => ({ wallet, ...(standings.get(wallet) ?? STRANGER) }));
  });
  const [hour, day, week] = nestedBlocks(populations);
  return { '1h': hour ?? [], '24h': day ?? [], '7d': week ?? [] };
}

/** Buyers per token, only for tokens with at least K_ANON buyers. */
function splitByToken(buys: readonly BuyEvent[], standings: Standings, asOf: number): Map<string, ByWindow> {
  const byMint = new Map<string, BuyEvent[]>();
  for (const buy of buys) {
    const list = byMint.get(buy.mint);
    if (list) list.push(buy);
    else byMint.set(buy.mint, [buy]);
  }
  const tokens = new Map<string, ByWindow>();
  for (const [mint, list] of byMint) {
    if (new Set(list.map((b) => b.wallet)).size >= K_ANON) tokens.set(mint, splitByWindow(list, standings, asOf));
  }
  return tokens;
}

export function buildView(
  present: PresentWallet[],
  allBuys: readonly BuyEvent[],
  asOf: number,
  holders: Holders = new Map(),
): HeatView {
  const trustBy = new Map(present.map((p) => [p.wallet, trustOf(p)]));
  const people = toBlocks(present.map(({ wallet, cell }) => ({ wallet, cell, trust: trustBy.get(wallet) ?? 0 })));
  // Buyers are grouped by the block they are counted in, so no area ever shows more buyers than people.
  const blockOf = new Map(
    people.flatMap((b) => b.wallets.map((w) => [w, { cell: b.cell, trust: trustBy.get(w) ?? 0 }] as const)),
  );
  const buys = allBuys.filter((b) => blockOf.has(b.wallet));
  return {
    asOf,
    present,
    buys,
    people,
    buyers: splitByWindow(buys, blockOf, asOf),
    tokens: splitByToken(buys, blockOf, asOf),
    holders,
  };
}

const walletsOf = (blocks: readonly Block[]) => new Set(blocks.flatMap((b) => b.wallets));

export interface Selection {
  people: Set<string>;
  /** People and buyers that can be placed in a cell of the asked resolution. */
  mapped: Set<string>;
  mappedBuyers: Set<string>;
  tokens: Map<string, Set<string>>;
}

function scopeFilter(scope: HeatScope): (b: Block) => boolean {
  if (scope.scope === 'all') return () => true;
  if (scope.wide) {
    // Blocks are never larger than resolution 4, so each one is in or out as a whole.
    const region = new Set(gridDisk(cellToParent(scope.cell, 4), 1));
    return (b) => b.cell !== null && region.has(cellToParent(b.cell, 4));
  }
  const disk = new Set(gridDisk(scope.cell, NEAR_RINGS));
  return (b) => isInsideDisk(b, disk);
}

/** The wallets behind one answer: always whole blocks. */
export function select(view: HeatView, scope: HeatScope, window: HeatWindow, res: CellResolution): Selection {
  const inScope = scopeFilter(scope);
  const onMap = (b: Block) => b.cell !== null && getResolution(b.cell) >= res;

  const people = view.people.filter(inScope);
  const tokens = new Map<string, Set<string>>();
  for (const [mint, blocks] of view.tokens) {
    const wallets = walletsOf(blocks[window].filter(inScope));
    if (wallets.size) tokens.set(mint, wallets);
  }
  return {
    people: walletsOf(people),
    mapped: walletsOf(people.filter(onMap)),
    mappedBuyers: walletsOf(view.buyers[window].filter((b) => inScope(b) && onMap(b))),
    tokens,
  };
}

type TokenCount = Pick<HotToken, 'mint' | 'buyers' | 'holding' | 'trend'>;
type Summary = Pick<HeatResult, 'cells' | 'people'> & { hot: TokenCount[] };

/** The buyers are whole blocks, so this count gives away as little as theirs. */
function countHolding(buyers: ReadonlySet<string>, holds: ReadonlyMap<string, boolean> | undefined): TokenCount['holding'] {
  const checked = [...buyers].filter((wallet) => holds?.has(wallet)).length;
  if (!holds || checked < buyers.size * ENOUGH_CHECKED) return null;
  // Someone who was not checked yet does not count, so this is never too high.
  const count = [...buyers].filter((wallet) => holds.get(wallet)).length;
  return count >= K_ANON ? count : 'few';
}

/** Tokens with at least K_ANON buyers among the chosen ones, hottest first. */
function rankChosen(input: {
  wallets: readonly ScopeWallet[];
  buys: readonly BuyEvent[];
  /** The wallets that count, per token. */
  tokens: ReadonlyMap<string, ReadonlySet<string>>;
  holders: Holders;
  window: HeatWindow;
  asOf: number;
}): TokenCount[] {
  const { wallets, buys, tokens, holders, window, asOf } = input;
  const ranked = rankTokens({ wallets, buys: buys.filter((b) => tokens.get(b.mint)?.has(b.wallet)), window, now: asOf });
  return kFilterTokens(ranked).map(({ mint, buyers, trend }) => ({
    mint,
    buyers,
    holding: countHolding(tokens.get(mint) ?? new Set(), holders.get(mint)),
    // The trend compares two halves of the buyers: with fewer than six, one half is too small to describe.
    trend: buyers >= 2 * K_ANON ? trend : null,
  }));
}

const rankPeople = (view: HeatView, chosen: Selection, window: HeatWindow): TokenCount[] =>
  rankChosen({
    wallets: view.present.filter((p) => chosen.people.has(p.wallet)),
    buys: view.buys,
    tokens: chosen.tokens,
    holders: view.holders,
    window,
    asOf: view.asOf,
  });

type HotByWindow = Record<HeatWindow, TokenCount[]>;

/** Tokens per window for a group without a place. */
function rankPlaceless(
  wallets: readonly ScopeWallet[],
  buys: readonly BuyEvent[],
  holders: Holders,
  asOf: number,
): HotByWindow {
  // The same blocks as on the map, so comparing two windows never points at fewer than three wallets.
  const standings = new Map(wallets.map((w) => [w.wallet, { cell: null, trust: trustOf(w) }]));
  const tokens = splitByToken(buys, standings, asOf);
  const rank = (window: HeatWindow) =>
    rankChosen({
      wallets,
      buys,
      tokens: new Map([...tokens].map(([mint, blocks]) => [mint, walletsOf(blocks[window])])),
      holders,
      window,
      asOf,
    });
  return { '1h': rank('1h'), '24h': rank('24h'), '7d': rank('7d') };
}

/** The sample's tokens per window, most buyers first. Counts only, without any place: we do not know where they are. */
export interface SampleView {
  size: number;
  /** Null while the sample is empty. */
  readAt: number | null;
  hot: HotByWindow;
}

export function buildSampleView({ wallets, buys, readAt }: Sample, asOf: number, holders: Holders = new Map()): SampleView {
  const hot = rankPlaceless(
    wallets.map((wallet) => ({ wallet, tier: 'seeker' })),
    buys,
    holders,
    asOf,
  );
  // Each wallet is read only every 45 minutes, so the latest part of an hour always looks quieter: no trend for 1 h.
  return { size: wallets.length, readAt, hot: { ...hot, '1h': hot['1h'].map((t) => ({ ...t, trend: null })) } };
}

/**
 * What the people in one room bought. Never where they are: someone could invite you into a room with two
 * accounts of their own, and the room's map would then show your area.
 */
export interface RoomView {
  /** Null when fewer than 3 count. */
  people: number | null;
  hot: HotByWindow;
}

export function buildRoomView({ wallets, buys }: RoomPeople, asOf: number, holders: Holders = new Map()): RoomView {
  return { people: wallets.length >= K_ANON ? wallets.length : null, hot: rankPlaceless(wallets, buys, holders, asOf) };
}

/** Counts only. Nothing here identifies a wallet. */
export function summarise(view: HeatView, scope: HeatScope, window: HeatWindow, res: CellResolution): Summary {
  const { present, asOf: now } = view;
  const chosen = select(view, scope, window, res);

  const groups = computeCellHeat({
    present: present.filter((p) => chosen.mapped.has(p.wallet)),
    buys: view.buys.filter((b) => chosen.mappedBuyers.has(b.wallet)),
    window,
    now,
  });
  const cells = kFilterCells(res === 7 ? groups : rollupCells(groups, res))
    .map(({ cell, people, buyers, intensity }): HeatCell => {
      const enough = buyers >= K_ANON;
      return { id: cell, h: enough ? Math.round(intensity * 10) / 10 : 0, people, buyers: enough ? buyers : null };
    })
    // By id: the order by heat would say more than the rounded value.
    .sort((a, b) => (a.id < b.id ? -1 : 1));

  const hot = rankPeople(view, chosen, window).slice(0, MAX_HOT + SPARE);

  return { cells, hot, people: chosen.people.size >= K_ANON ? chosen.people.size : null };
}

/** Larger cells when nothing can be shown at the asked size, so a zoomed-in map is not empty for no reason. */
function summariseCoarser(view: HeatView, scope: HeatScope, window: HeatWindow, res: CellResolution): Summary {
  const asked = summarise(view, scope, window, res);
  if (asked.cells.length || asked.people === null) return asked;
  for (const coarser of ([6, 5, 4] as const).filter((r) => r < res)) {
    const summary = summarise(view, scope, window, coarser);
    if (summary.cells.length) return summary;
  }
  return asked;
}

/** Nearby first. When nothing is hot there, the region, if it has more to show. */
function answer(view: HeatView, scope: HeatScope, window: HeatWindow, res: CellResolution) {
  const near = summariseCoarser(view, scope, window, res);
  if (scope.scope === 'all') return { ...near, area: 'all' as const };
  if (!near.hot.length) {
    const region = summariseCoarser(view, { ...scope, wide: true }, window, res);
    if (region.hot.length || (near.people === null && region.people !== null)) {
      return { ...region, area: 'region' as const };
    }
  }
  return { ...near, area: 'near' as const };
}

/**
 * "All Seekers" shows Thermal's own people once they have enough tokens, or at least as many as the sample.
 * Until then it shows the sample, and says so. The two are never added up.
 */
export const showSample = (community: number, sample: number): boolean => community < ENOUGH_HOT && sample > community;

/** What one group of people did with one token. Every count is null below 3, zero included. */
export interface CrowdStats {
  source: HeatSource;
  /** How many people were looked at. Null when fewer than 3. */
  size: number | null;
  /** Bought it this week. */
  buyers: number | null;
  /** And how many of those still have it, or only moved it, for example to stake it. */
  holding: TokenCount['holding'];
  boughtToday: number | null;
  soldToday: number | null;
  /** What they paid on average this week, in USD, rounded. */
  paid: number | null;
}
type Crowd = Map<string, Omit<CrowdStats, 'source' | 'size'>>;

/** Three digits: enough to compare with, too few to find somebody's trade by. */
const rounded = (n: number): number => Number(n.toPrecision(3));

/** Every token that enough of these people bought or sold. Built from whole blocks, like everything else. */
export function buildCrowd(input: {
  wallets: readonly ScopeWallet[];
  buys: readonly BuyEvent[];
  sells: readonly BuyEvent[];
  holders: Holders;
  paid: Paid;
  asOf: number;
}): Crowd {
  const { wallets, holders, paid, asOf } = input;
  const standings = new Map(wallets.map((w) => [w.wallet, { cell: null, trust: trustOf(w) }]));
  const known = (events: readonly BuyEvent[]) => events.filter((e) => standings.has(e.wallet));
  const bought = splitByToken(known(input.buys), standings, asOf);
  const sold = splitByToken(known(input.sells), standings, asOf);
  const count = (blocks: ByWindow | undefined, window: HeatWindow) => walletsOf(blocks?.[window] ?? []).size || null;

  const crowd: Crowd = new Map();
  for (const mint of new Set([...bought.keys(), ...sold.keys()])) {
    const buyers = walletsOf(bought.get(mint)?.['7d'] ?? []);
    const prices = [...buyers].flatMap((w) => paid.get(mint)?.get(w) ?? []);
    const amount = prices.reduce((sum, p) => sum + p.amount, 0);
    const stats = {
      buyers: buyers.size || null,
      holding: buyers.size ? countHolding(buyers, holders.get(mint)) : null,
      boughtToday: count(bought.get(mint), '24h'),
      soldToday: count(sold.get(mint), '24h'),
      paid: prices.length >= K_ANON && amount > 0 ? rounded(prices.reduce((sum, p) => sum + p.usd, 0) / amount) : null,
    };
    if (stats.buyers || stats.soldToday) crowd.set(mint, stats);
  }
  return crowd;
}

export interface Move extends TokenDetails, CrowdStats {
  mint: string;
}

export interface Moves {
  source: HeatSource;
  size: number | null;
  /** More people bought than sold in the last 24 hours, the clearest first. */
  arriving: Move[];
  leaving: Move[];
  /** Unix seconds. */
  updatedAt: number;
}

/** People on Thermal only. */
export interface LocalStats {
  /** Null when fewer than 3. */
  buyers: number | null;
  trend: TrendLabel | null;
  area: Exclude<HeatResult['area'], 'room'>;
  /** The same token in the sample, only while "All Seekers" shows the sample. */
  sample?: { buyers: number | null; trend: TrendLabel | null; size: number };
}

/** One token in one scope, from the same blocks as the map. Nearby first, then the region. */
export function tokenStats(view: HeatView, scope: HeatScope, window: HeatWindow, mint: string): LocalStats {
  const count = (s: HeatScope) => rankPeople(view, select(view, s, window, 4), window).find((t) => t.mint === mint);
  const stats = (area: LocalStats['area'], t?: TokenCount): LocalStats => ({
    buyers: t?.buyers ?? null,
    trend: t?.trend ?? null,
    area,
  });
  if (scope.scope === 'all') return stats('all', count(scope));
  const near = count(scope);
  if (near) return stats('near', near);
  const region = count({ ...scope, wide: true });
  return region ? stats('region', region) : stats('near');
}

export interface HeatService {
  heat(scope: HeatScope, window: HeatWindow, res: CellResolution): Promise<HeatResult>;
  /** Only for members: check that first. */
  room(roomId: string, window: HeatWindow): Promise<HeatResult>;
  top(cell: string): Promise<Pick<HeatResult, 'hot' | 'updatedAt'>>;
  token(mint: string, scope: HeatScope, window: HeatWindow): Promise<LocalStats>;
  /** What people did with one token. Null while there is nobody to ask. */
  crowd(mint: string): Promise<CrowdStats | null>;
  moves(): Promise<Moves>;
}

export interface HeatDeps {
  db: Db;
  market: Pick<MarketService, 'getTokens'>;
  /** Epoch ms. */
  now: () => number;
}

export function createHeat({ db, market, now }: HeatDeps): HeatService {
  // All answers within a minute come from one view, so they always agree with each other.
  const views = new TtlCache<{
    view: HeatView;
    sample: SampleView;
    /** People on Thermal, and the sample. Never added up. */
    crowds: { community: Crowd; sample: Crowd };
    updatedAt: number;
    results: Map<string, Promise<HeatResult>>;
  }>({ now });
  const roomViews = new TtlCache<{ view: RoomView; updatedAt: number }>({ now });
  const tops = new TtlCache<Pick<HeatResult, 'hot' | 'updatedAt'>>({ now });

  const clock = () => {
    const updatedAt = Math.floor(now() / 1000);
    // Rounded up: nothing older than its window ever counts.
    const asOf = Math.ceil(updatedAt / CLOCK_STEP) * CLOCK_STEP;
    return { updatedAt, asOf, weekAgo: asOf - windowSeconds('7d') };
  };

  /** The hottest, with names and prices. Dollars and staked SOL are left out: nobody bets on those. */
  async function withDetails(ranked: readonly TokenCount[]): Promise<HotToken[]> {
    const candidates = ranked.filter((t) => !isExcludedMint(t.mint)).slice(0, MAX_HOT + SPARE);
    if (!candidates.length) return [];
    const details = await market.getTokens([WSOL_MINT, ...candidates.map((t) => t.mint)]);
    const solPrice = details.get(WSOL_MINT)?.price ?? null;
    return candidates
      .map(({ mint, ...rest }) => ({
        mint,
        ...(details.get(mint) ?? { symbol: null, name: null, image: null, price: null, change24h: null }),
        ...rest,
      }))
      .filter((t) => !isParked(t, solPrice))
      .slice(0, MAX_HOT);
  }

  const currentView = () =>
    views.wrap('view', CACHE_MS, async () => {
      const { updatedAt, asOf, weekAgo } = clock();
      const presentSince = asOf - PRESENCE_TTL;
      const [rows, rawBuys, sample, holders, rawSells, sampleSells, paid] = await Promise.all([
        listPresent(db, presentSince),
        listBuys(db, weekAgo, presentSince),
        loadSample(db, weekAgo),
        loadHolders(db, weekAgo, updatedAt - HOLDING_MAX_AGE),
        listSells(db, 'sells', weekAgo),
        listSells(db, 'pulse_sells', weekAgo),
        loadPaid(db, weekAgo),
      ]);
      // From here on, one person's wallets are one entry. The sample is left as it is.
      const { present, rename } = collapse(rows);
      const buys = renameEvents(rawBuys, rename);
      const sells = renameEvents(rawSells, rename);
      const ownHolders = renameHolders(holders, rename);
      const ownPaid = renamePaid(paid, rename);
      const sampled = sample.wallets.map((wallet): ScopeWallet => ({ wallet, tier: 'seeker' }));
      return {
        crowds: {
          community: buildCrowd({ wallets: present, buys, sells, holders: ownHolders, paid: ownPaid, asOf }),
          sample: buildCrowd({ wallets: sampled, buys: sample.buys, sells: sampleSells, holders, paid, asOf }),
        },
        view: buildView(present, buys, asOf, ownHolders),
        sample: buildSampleView(sample, asOf, holders),
        updatedAt,
        results: new Map(),
      };
    });

  async function heat(scope: HeatScope, window: HeatWindow, res: CellResolution): Promise<HeatResult> {
    const { view, sample, updatedAt, results } = await currentView();
    const key = [scope.scope, scope.scope === 'near' ? scope.cell : '', window, res].join(':');
    const cached = results.get(key);
    if (cached) return cached;
    const result = (async () => {
      const own = answer(view, scope, window, res);
      const useSample = scope.scope === 'all' && showSample(own.hot.length, sample.hot[window].length);
      const hot = useSample ? sample.hot[window] : own.hot;
      return {
        ...(useSample ? { source: 'seeker-sample' as const, sampleSize: sample.size } : { source: 'community' as const }),
        cells: useSample ? [] : own.cells,
        hot: await withDetails(hot),
        people: useSample ? null : own.people,
        area: own.area,
        updatedAt: (useSample && sample.readAt) || updatedAt,
      };
    })();
    results.set(key, result);
    return result;
  }

  async function room(roomId: string, window: HeatWindow): Promise<HeatResult> {
    const { view, updatedAt } = await roomViews.wrap(roomId, CACHE_MS, async () => {
      const { updatedAt, asOf, weekAgo } = clock();
      const [people, holders] = await Promise.all([
        loadRoomPeople(db, roomId, weekAgo),
        loadHolders(db, weekAgo, updatedAt - HOLDING_MAX_AGE),
      ]);
      return { view: buildRoomView(people, asOf, holders), updatedAt };
    });
    return {
      source: 'community',
      cells: [],
      hot: await withDetails(view.hot[window]),
      people: view.people,
      area: 'room',
      updatedAt,
    };
  }

  /** Thermal's own people speak for a token as soon as enough of them bought it. */
  async function crowd(mint: string): Promise<CrowdStats | null> {
    const { view, sample, crowds } = await currentView();
    const none = { buyers: null, holding: null, boughtToday: null, soldToday: null, paid: null };
    const own = crowds.community.get(mint);
    if (own?.buyers) {
      const size = view.present.length >= K_ANON ? view.present.length : null;
      return { source: 'community', size, ...own };
    }
    if (sample.size < K_ANON) return null;
    return { source: 'seeker-sample', size: sample.size, ...(crowds.sample.get(mint) ?? none) };
  }

  const movesCache = new TtlCache<Moves>({ now });
  const moves = () =>
    movesCache.wrap('moves', CACHE_MS, async (): Promise<Moves> => {
      const { view, sample, crowds, updatedAt } = await currentView();
      const active = (c: Crowd) => [...c.values()].filter((t) => t.boughtToday || t.soldToday).length;
      const own = !showSample(active(crowds.community), active(crowds.sample));
      const source: HeatSource = own ? 'community' : 'seeker-sample';
      const size = own ? (view.present.length >= K_ANON ? view.present.length : null) : sample.size;
      const balance = (t: { boughtToday: number | null; soldToday: number | null }) => (t.boughtToday ?? 0) - (t.soldToday ?? 0);
      const all = [...(own ? crowds.community : crowds.sample)].filter(([mint, t]) => balance(t) !== 0 && !isExcludedMint(mint));
      all.sort(([, a], [, b]) => Math.abs(balance(b)) - Math.abs(balance(a)));
      const some = all.slice(0, MAX_HOT + SPARE);
      const details = await market.getTokens([WSOL_MINT, ...some.map(([mint]) => mint)]);
      const solPrice = details.get(WSOL_MINT)?.price ?? null;
      const rows = some.flatMap(([mint, stats]): Move[] => {
        const token = details.get(mint);
        return token?.symbol && !isParked(token, solPrice) ? [{ mint, ...token, source, size, ...stats }] : [];
      });
      return {
        source,
        size,
        arriving: rows.filter((r) => balance(r) > 0).slice(0, MOVES),
        leaving: rows.filter((r) => balance(r) < 0).slice(0, MOVES),
        updatedAt: (!own && sample.readAt) || updatedAt,
      };
    });

  return {
    heat,
    room,
    crowd,
    moves,
    top: (cell) =>
      tops.wrap(cell, TOP_CACHE_MS, async () => {
        const { hot, updatedAt } = await heat({ scope: 'near', cell }, '24h', 7);
        return { hot: hot.slice(0, TOP_HOT), updatedAt };
      }),
    token: async (mint, scope, window) => {
      const { view, sample } = await currentView();
      const own = tokenStats(view, scope, window, mint);
      if (scope.scope !== 'all') return own;
      const community = rankPeople(view, select(view, scope, window, 4), window).length;
      if (!showSample(community, sample.hot[window].length)) return own;
      const found = sample.hot[window].find((t) => t.mint === mint);
      return { ...own, sample: { buyers: found?.buyers ?? null, trend: found?.trend ?? null, size: sample.size } };
    },
  };
}
