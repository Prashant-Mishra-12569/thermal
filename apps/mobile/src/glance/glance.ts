import type { Crowd, Heat, HeatQuery, OwnCoin, Trending } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { moodOf } from '@/src/crowd/words'

/** What fits in one look: the widget, and the alerts. Pure logic, so it can run without any screen. */
export interface Glance {
  title: string
  /** Whose buys these are, when it is not people around the user. */
  note: string | null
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
  /** Said under the name instead of the number of buyers. */
  line?: string
  /** Its colour, when that says something else than its size. 0 is burnt out: people are leaving. */
  warmth?: number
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
    if (rows.length) return { title: copy.heat.title, note: null, rows, at: now }
  }
  const all = await api.heat({ scope: 'all', window: '24h', zoom: ZOOM })
  const rows = toRows(all.hot)
  if (rows.length) {
    const note = all.source === 'seeker-sample' ? copy.widget.sample : copy.widget.everywhere
    return { title: copy.widget.owners, note, rows, at: now }
  }

  const { pools } = await api.trending()
  const seen = new Set<string>()
  const trending = pools.filter((p) => p.symbol !== null && !seen.has(p.mint) && seen.add(p.mint)).slice(0, ROWS)
  return {
    title: copy.heat.trending,
    note: copy.widget.everywhere,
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

const WARMTH = { leaving: 0, steady: 0.5, arriving: 0.9 } as const

function shortLine(crowd: Crowd | null): string {
  const { widget } = copy
  const mood = moodOf(crowd)
  if (mood === 'leaving') return widget.sold(crowd!.soldToday!)
  if (mood === 'arriving') return widget.bought(crowd!.boughtToday!)
  return crowd?.buyers && typeof crowd.holding === 'number' ? widget.hold(crowd.holding, crowd.buyers) : ''
}

/** The user's own coins: as large as they are worth, as warm as the crowd is about them. */
export async function loadCoinsGlance(
  api: { coins(): Promise<OwnCoin[]> },
  signedIn: boolean,
  now: number,
): Promise<Glance> {
  if (!signedIn) return { title: copy.widget.coins, note: copy.widget.coinsEmpty, rows: [], at: now }
  const coins = (await api.coins()).filter((c) => c.symbol !== null)
  // Whatever people are leaving has to be seen, however small it is.
  const leaving = coins.filter((c) => moodOf(c.crowd) === 'leaving')
  const shown = [...leaving, ...coins.filter((c) => !leaving.includes(c))]
    .slice(0, ROWS)
    .sort((a, b) => b.valueUsd - a.valueUsd)
  const most = Math.max(0.01, ...shown.map((c) => c.valueUsd))
  return {
    title: copy.widget.coins,
    note: null,
    rows: shown.map((c) => ({
      mint: c.mint,
      symbol: c.symbol!,
      buyers: null,
      change24h: c.change24h,
      heat: 0.2 + 0.7 * Math.sqrt(c.valueUsd / most),
      line: shortLine(c.crowd),
      warmth: WARMTH[moodOf(c.crowd)],
    })),
    at: now,
  }
}
