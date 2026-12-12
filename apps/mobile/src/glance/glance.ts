import type { Heat, HeatQuery, Trending } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'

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
  /** From 0 to 1, compared with the first row. */
  heat: number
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
