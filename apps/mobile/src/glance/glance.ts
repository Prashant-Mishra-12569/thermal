import type { Crowd, Heat, HeatQuery, Move, Moves, OwnCoin, Trending } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { moodOf } from '@/src/crowd/words'

/** What fits in one look: the widget, and the alerts. Pure logic, so it can run without any screen. */
export interface Glance {
  title: string
  /** Whose buys these are, when it is not people around the user. */
  note: string | null
  /** Said under the one large number: who these people are. */
  who: string
  /** How many people were asked, when that is known. */
  asked?: number
  rows: GlanceRow[]
  /** Epoch ms. */
  at: number
}

export interface GlanceRow {
  mint: string
  symbol: string
  /** Null for tokens that are only trending. */
  buyers: number | null
  change24h: number | null
  /** From 0 to 1, compared with the first row. Also the size. */
  heat: number
  /** People who came and who left. Each one is drawn. */
  flow?: Flow
}

export interface Flow {
  /** Null when there are too few to say. */
  came: number | null
  left: number | null
  /** Bought and sold today, or still has it and let it go when today was quiet. */
  over: 'day' | 'week'
}

export interface GlanceApi {
  heat(query: HeatQuery): Promise<Heat>
  trending(): Promise<Trending>
}

const ROWS = 3
/** For lists only: no hexagons are drawn. */
const ZOOM = 4

const toRows = (hot: Heat['hot']): GlanceRow[] => {
  const top = hot.filter((t) => t.symbol !== null).slice(0, ROWS)
  const most = Math.max(1, ...top.map((t) => t.buyers))
  return top.map((t) => ({
    mint: t.mint,
    symbol: t.symbol!,
    buyers: t.buyers,
    change24h: t.change24h,
    heat: 0.15 + 0.75 * (t.buyers / most),
  }))
}

/** Around the user first. When it is quiet there: Seeker owners everywhere, and it says so. */
export async function loadGlance(api: GlanceApi, cell: string | undefined, now: number): Promise<Glance> {
  if (cell) {
    const near = await api.heat({ scope: 'near', window: '24h', cell, zoom: ZOOM })
    const rows = toRows(near.hot)
    if (rows.length) return { title: copy.heat.title, note: null, who: copy.widget.who.near, rows, at: now }
  }
  const all = await api.heat({ scope: 'all', window: '24h', zoom: ZOOM })
  const rows = toRows(all.hot)
  if (rows.length) {
    const sample = all.source === 'seeker-sample'
    return {
      title: copy.widget.owners,
      note: sample ? copy.widget.sample : copy.widget.everywhere,
      who: sample ? copy.widget.who.sample(all.sampleSize ?? null) : copy.widget.who.thermal,
      asked: sample ? all.sampleSize : undefined,
      rows,
      at: now,
    }
  }

  const { pools } = await api.trending()
  const seen = new Set<string>()
  const trending = pools.filter((p) => p.symbol !== null && !seen.has(p.mint) && seen.add(p.mint)).slice(0, ROWS)
  return {
    title: copy.heat.trending,
    note: copy.widget.everywhere,
    who: copy.widget.who.trending,
    rows: trending.map((p) => ({
      mint: p.mint,
      symbol: p.symbol!,
      buyers: null,
      change24h: p.change24h,
      heat: 0.3,
    })),
    at: now,
  }
}

/** What happened today. On a quiet day: how many of this week's buyers still have it. */
export function flowOf(crowd: Crowd | null): Flow {
  if (crowd?.boughtToday || crowd?.soldToday) return { came: crowd.boughtToday, left: crowd.soldToday, over: 'day' }
  if (crowd?.buyers && typeof crowd.holding === 'number')
    return { came: crowd.holding, left: Math.max(0, crowd.buyers - crowd.holding), over: 'week' }
  return { came: null, left: null, over: 'day' }
}

/** Where the crowd is going, for someone without coins of their own. */
async function loadMovesGlance(api: CoinsApi, now: number): Promise<Glance> {
  const { leaving, arriving, source } = await api.moves()
  // Both directions, when there are both.
  const picked = [...arriving.slice(0, 1), ...leaving.slice(0, 1), ...arriving.slice(1), ...leaving.slice(1)]
  const shown = picked.filter((m) => m.symbol !== null).slice(0, ROWS)
  const people = (m: Move) => Math.max(m.boughtToday ?? 0, m.soldToday ?? 0)
  const most = Math.max(1, ...shown.map(people))
  return {
    title: copy.widget.moves,
    note: source === 'seeker-sample' ? copy.widget.sample : null,
    who: '',
    rows: shown
      .sort((a, b) => people(b) - people(a))
      .map((m) => ({
        mint: m.mint,
        symbol: m.symbol!,
        buyers: null,
        change24h: m.change24h,
        heat: 0.2 + 0.7 * Math.sqrt(people(m) / most),
        flow: flowOf(m),
      })),
    at: now,
  }
}

export interface CoinsApi {
  coins(): Promise<OwnCoin[]>
  moves(): Promise<Moves>
}

/** The user's own coins: the most valuable first, next to what everyone else does with them. */
export async function loadCoinsGlance(api: CoinsApi, signedIn: boolean, now: number): Promise<Glance> {
  const coins = signedIn ? (await api.coins()).filter((c) => c.symbol !== null) : []
  if (!coins.length) return loadMovesGlance(api, now)
  // Whatever people are leaving has to be seen, however small it is.
  const leaving = coins.filter((c) => moodOf(c.crowd) === 'leaving')
  const shown = [...leaving, ...coins.filter((c) => !leaving.includes(c))]
    .slice(0, ROWS)
    .sort((a, b) => b.valueUsd - a.valueUsd)
  const most = Math.max(0.01, ...shown.map((c) => c.valueUsd))
  return {
    title: copy.widget.coins,
    note: null,
    who: '',
    rows: shown.map((c) => ({
      mint: c.mint,
      symbol: c.symbol!,
      buyers: null,
      change24h: c.change24h,
      heat: 0.2 + 0.7 * Math.sqrt(c.valueUsd / most),
      flow: flowOf(c.crowd),
    })),
    at: now,
  }
}
