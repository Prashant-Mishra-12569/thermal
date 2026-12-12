import {
  computeCellHeat,
  isInWindow,
  K_ANON,
  kFilterCells,
  kFilterTokens,
  rankTokens,
  rollupCells,
  windowSeconds,
  type BuyEvent,
  type HeatWindow,
  type PresentWallet,
  type TrendLabel,
} from '@thermal/shared';
import { cellToParent, getResolution, gridDisk } from 'h3-js';
import { listPresent } from '../db/presence.js';
import { listBuys } from '../db/trades.js';
import type { Db } from '../db/types.js';
import { isInsideDisk, nestedBlocks, toBlocks, type Block, type Located } from '../lib/blocks.js';
import { TtlCache } from '../lib/cache.js';
import type { MarketService, TokenDetails } from './market.js';

const CACHE_MS = 60_000;
const TOP_CACHE_MS = 5 * 60_000;
const MAX_HOT = 20;
const TOP_HOT = 3;
const NEAR_RINGS = 2;
const PRESENCE_TTL = 24 * 3600;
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
  trend: TrendLabel | null;
}

export interface HeatResult {
  cells: HeatCell[];
  hot: HotToken[];
  /** Null when fewer than 3. */
  people: number | null;
  /** What the answer covers. 'region' when it was too quiet nearby. */
  area: 'near' | 'region' | 'all';
  /** Unix seconds. */
  updatedAt: number;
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
}

export function buildView(present: PresentWallet[], allBuys: readonly BuyEvent[], asOf: number): HeatView {
  const people = toBlocks(present);
  // Buyers are grouped by the block they are counted in, so no area ever shows more buyers than people.
  const blockOf = new Map(people.flatMap((b) => b.wallets.map((w) => [w, b.cell] as const)));
  const buys = allBuys.filter((b) => blockOf.has(b.wallet));

  const split = (list: readonly BuyEvent[]): ByWindow => {
    const populations = WINDOWS.map((window): Located[] => {
      const wallets = new Set(list.filter((b) => isInWindow(b.ts, window, asOf)).map((b) => b.wallet));
      return [...wallets].map((wallet) => ({ wallet, cell: blockOf.get(wallet) ?? null }));
    });
    const [hour, day, week] = nestedBlocks(populations);
    return { '1h': hour ?? [], '24h': day ?? [], '7d': week ?? [] };
  };

  const byMint = new Map<string, BuyEvent[]>();
  for (const buy of buys) {
    const list = byMint.get(buy.mint);
    if (list) list.push(buy);
    else byMint.set(buy.mint, [buy]);
  }
  const tokens = new Map<string, ByWindow>();
  for (const [mint, list] of byMint) {
    if (new Set(list.map((b) => b.wallet)).size >= K_ANON) tokens.set(mint, split(list));
  }
  return { asOf, present, buys, people, buyers: split(buys), tokens };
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

type TokenCount = Pick<HotToken, 'mint' | 'buyers' | 'trend'>;
type Summary = Omit<HeatResult, 'hot' | 'area' | 'updatedAt'> & { hot: TokenCount[] };

/** Tokens with at least K_ANON buyers among the chosen blocks, hottest first. */
function rankChosen(view: HeatView, chosen: Selection, window: HeatWindow): TokenCount[] {
  const tokens = rankTokens({
    wallets: view.present.filter((p) => chosen.people.has(p.wallet)),
    buys: view.buys.filter((b) => chosen.tokens.get(b.mint)?.has(b.wallet)),
    window,
    now: view.asOf,
  });
  return kFilterTokens(tokens).map(({ mint, buyers, trend }) => ({
    mint,
    buyers,
    // The trend compares two halves of the buyers: with fewer than six, one half is too small to describe.
    trend: buyers >= 2 * K_ANON ? trend : null,
  }));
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

  const hot = rankChosen(view, chosen, window).slice(0, MAX_HOT);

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

export interface LocalStats {
  /** Null when fewer than 3. */
  buyers: number | null;
  trend: TrendLabel | null;
  area: HeatResult['area'];
}

/** One token in one scope, from the same blocks as the map. Nearby first, then the region. */
export function tokenStats(view: HeatView, scope: HeatScope, window: HeatWindow, mint: string): LocalStats {
  const count = (s: HeatScope) => rankChosen(view, select(view, s, window, 4), window).find((t) => t.mint === mint);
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
  top(cell: string): Promise<Pick<HeatResult, 'hot' | 'updatedAt'>>;
  token(mint: string, scope: HeatScope, window: HeatWindow): Promise<LocalStats>;
}

export interface HeatDeps {
  db: Db;
  market: Pick<MarketService, 'getTokens'>;
  /** Epoch ms. */
  now: () => number;
}

export function createHeat({ db, market, now }: HeatDeps): HeatService {
  // All answers within a minute come from one view, so they always agree with each other.
  const views = new TtlCache<{ view: HeatView; updatedAt: number; results: Map<string, Promise<HeatResult>> }>({ now });
  const tops = new TtlCache<Pick<HeatResult, 'hot' | 'updatedAt'>>({ now });

  const currentView = () =>
    views.wrap('view', CACHE_MS, async () => {
      const updatedAt = Math.floor(now() / 1000);
      // Rounded up: nothing older than its window ever counts.
      const asOf = Math.ceil(updatedAt / CLOCK_STEP) * CLOCK_STEP;
      const presentSince = asOf - PRESENCE_TTL;
      const [present, buys] = await Promise.all([
        listPresent(db, presentSince),
        listBuys(db, asOf - windowSeconds('7d'), presentSince),
      ]);
      return { view: buildView(present, buys, asOf), updatedAt, results: new Map() };
    });

  async function heat(scope: HeatScope, window: HeatWindow, res: CellResolution): Promise<HeatResult> {
    const { view, updatedAt, results } = await currentView();
    const key = [scope.scope, scope.scope === 'near' ? scope.cell : '', window, res].join(':');
    const cached = results.get(key);
    if (cached) return cached;
    const result = (async () => {
      const { cells, hot, people, area } = answer(view, scope, window, res);
      const details = await market.getTokens(hot.map((t) => t.mint));
      return {
        cells,
        hot: hot.map(({ mint, ...rest }) => ({
          mint,
          ...(details.get(mint) ?? { symbol: null, name: null, image: null, price: null, change24h: null }),
          ...rest,
        })),
        people,
        area,
        updatedAt,
      };
    })();
    results.set(key, result);
    return result;
  }

  return {
    heat,
    top: (cell) =>
      tops.wrap(cell, TOP_CACHE_MS, async () => {
        const { hot, updatedAt } = await heat({ scope: 'near', cell }, '24h', 7);
        return { hot: hot.slice(0, TOP_HOT), updatedAt };
      }),
    token: async (mint, scope, window) => tokenStats((await currentView()).view, scope, window, mint),
  };
}
