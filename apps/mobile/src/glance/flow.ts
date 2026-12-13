import { HEX_RATIO, hexPoints } from '@/src/theme/hex-shape'
import { colors } from '@/src/theme/tokens'
import { headerOf, LOOKS, picture, round, type Look } from './field'
import type { Flow } from './glance'

/** The widget of people who come and go: one hexagon each, leaving to the left and coming in to the right. */

/** For the name of the coin, and for a number at either end. */
export const NAME = 62
export const COUNT = 42
export const EDGE = 16
const LARGEST = 13
const SMALLEST = 3.6
const GAP = 1.6
/** Below this width only the people who came in get a number. Those who left can be counted. */
const NARROW = 240
/** Between the last hexagon and its number. */
const BESIDE = 5

export interface FlowRow {
  /** The middle of the row. */
  y: number
  height: number
  came: number
  left: number
  /** Where the hexagons end on both sides, and the numbers begin. */
  from: number
  to: number
}

export interface FlowPlan {
  /** Where the two sides meet. */
  axis: number
  r: number
  /** How many hexagons stand on top of each other. */
  lanes: number
  /** For the name of the coin. */
  name: number
  narrow: boolean
  rows: FlowRow[]
}

export function planFlow(width: number, height: number, flows: readonly Flow[]): FlowPlan {
  const header = headerOf(height)
  const each = Math.min(70, (height - header - 8) / Math.max(1, flows.length))
  const lanes = each >= 56 ? 3 : 2
  const columns = (people: number) => Math.ceil(people / lanes)
  const narrow = width < NARROW
  const name = narrow ? 48 : NAME
  const from = EDGE + name + (narrow ? 0 : COUNT)
  const room = width - 8 - COUNT - BESIDE * 2 - from
  const most = (side: 'came' | 'left', scale: number) =>
    Math.max(1, ...flows.map((f) => columns(Math.round((f[side] ?? 0) * scale))))
  const radiusAt = (scale: number) => {
    const across = most('left', scale) + most('came', scale) + 1.6
    return Math.min(LARGEST, (each - 9) / (0.5 + lanes * 1.5), (room / across / HEX_RATIO - GAP) / 2)
  }
  // With very many people a hexagon stands for more than one. The numbers next to it stay exact.
  let scale = 1
  while (radiusAt(scale) < SMALLEST && scale > 0.05) scale *= 0.9
  const r = Math.max(2, radiusAt(scale))
  const step = (r * 2 + GAP) * HEX_RATIO
  const [l, c] = [most('left', scale), most('came', scale)]
  // Both sides together in the middle of the room there is.
  const axis = from + BESIDE + (room - (l + c + 1) * step) / 2 + (l + 0.5) * step
  const shown = (people: number | null) => (people ? Math.max(1, Math.round(people * scale)) : 0)
  const reach = (people: number) => (people ? (columns(people) + (people > 1 ? 0.75 : 0.25)) * step + BESIDE : 8)
  return {
    axis,
    r,
    lanes,
    name,
    narrow,
    rows: flows.map((f, i) => {
      const [came, left] = [shown(f.came), shown(f.left)]
      return {
        y: header + each * (i + 0.5),
        height: each,
        came,
        left,
        from: axis - reach(left),
        to: axis + reach(came),
      }
    }),
  }
}

const WARM = [colors.heat4, '#F4505A', colors.heat3, '#FF8550', colors.heat2]

export function drawFlow(width: number, height: number, plan: FlowPlan, look: Look): string {
  const { ash, line } = LOOKS[look]
  const { axis, r, rows, lanes } = plan
  const stepX = (r * 2 + GAP) * HEX_RATIO
  const stepY = (r * 2 + GAP) * 0.75
  const place = (person: number, y: number) => {
    const lane = person % lanes
    const away = (Math.floor(person / lanes) + 0.75 + (lane % 2) / 2) * stepX
    return { away, y: y + (lane - (lanes - 1) / 2) * stepY }
  }
  const drawn = rows.map((row) => {
    const parts: string[] = []
    for (let i = 0; i < row.came; i++) {
      const { away, y } = place(i, row.y)
      const fill = WARM[Math.min(WARM.length - 1, Math.floor((i / Math.max(8, row.came)) * WARM.length))]!
      parts.push(`<polygon points="${hexPoints(round(axis + away), round(y), round(r))}" fill="${fill}"/>`)
    }
    for (let i = 0; i < row.left; i++) {
      const { away, y } = place(i, row.y)
      parts.push(
        `<polygon points="${hexPoints(round(axis - away), round(y), round(r - 1))}" fill="none" stroke="${ash}" stroke-width="2" stroke-linejoin="round"/>`,
      )
    }
    // Nobody to show: a few empty places.
    if (!parts.length)
      for (const side of [-1, 1])
        for (let i = 0; i < lanes; i++) {
          const { away, y } = place(i, row.y)
          parts.push(`<polygon points="${hexPoints(round(axis + side * away), round(y), round(r))}" fill="${line}"/>`)
        }
    return parts.join('')
  })
  const first = rows[0]
  const last = rows.at(-1)
  const middle =
    first && last
      ? `<line x1="${round(axis)}" x2="${round(axis)}" y1="${round(first.y - first.height * 0.4)}" y2="${round(last.y + last.height * 0.4)}" stroke="${line}" stroke-width="1.5" stroke-linecap="round"/>`
      : ''
  return picture(width, height, '', middle + drawn.join(''))
}
