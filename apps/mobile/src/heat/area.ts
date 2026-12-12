import type { HeatCell } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'

const SIZES: Record<string, string> = copy.area.size

/** "About 5 km²", from the hexagon's own size. */
export const areaSize = (id: string): string => SIZES[parseInt(id[1] ?? '', 16)] ?? copy.area.title

/** How warm one hexagon is next to the others on the map. Heat comes in steps of 0.1, so ties are common. */
export function warmth(cell: HeatCell, cells: readonly HeatCell[]): string {
  const { warmth: words } = copy.area
  if (cell.h === 0) return words.quiet
  if (cells.length < 2) return words.only
  const warmer = cells.filter((c) => c.h > cell.h).length
  const cooler = cells.filter((c) => c.h < cell.h).length
  if (!warmer) return cooler === cells.length - 1 ? words.warmest : words.tied
  return cooler ? words.middle(cooler, cells.length - 1) : words.coolest
}

/** Hottest first. Equal ones always come in the same order, so nothing jumps between refreshes. */
export const byHeat = (cells: readonly HeatCell[]): HeatCell[] =>
  [...cells].sort((a, b) => b.h - a.h || (b.buyers ?? 0) - (a.buyers ?? 0) || (a.id < b.id ? -1 : 1))
