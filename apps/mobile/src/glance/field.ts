import { HEX_RATIO, hexPoints } from '@/src/theme/hex-shape'
import { colors, heatColor, heatRamp } from '@/src/theme/tokens'

/** The widget as a picture: a fine honeycomb that is warmed by three large hexagons, one per token. */

export type Look = 'light' | 'dark'

export const LOOKS = {
  light: { ground: colors.paper, tile: '#F1ECE4', ash: '#CFC7BB', words: colors.ink, quiet: colors.ink2 },
  dark: { ground: '#171310', tile: '#25201B', ash: '#9A9187', words: colors.paper, quiet: '#B5ADA3' },
} as const

export interface Bloom {
  x: number
  y: number
  /** Distance from the middle to a tip, in dp. Grows with the number of buyers. */
  r: number
  /** 0 is burnt out: grey, and it warms nothing. */
  heat: number
}

/** Room for the title. A low widget gets a smaller one. */
export const headerOf = (height: number): number => (height < 150 ? 27 : 38)
const FOOTER = 12
export const CORNER = 26
const TILE = 10
const GAP = 2.4
const SMALLEST = 22
/** How far the warmth of a full-size hexagon reaches, in dp. */
const REACH = 74

/** Places in a box of 1 by 1, the hottest first: for a wide widget, and for one that is closer to a square. */
const PLACES = {
  wide: [
    [0.22, 0.5],
    [0.55, 0.42],
    [0.83, 0.56],
  ],
  square: [
    [0.31, 0.46],
    [0.77, 0.27],
    [0.71, 0.76],
  ],
} as const

/** Where the hexagons go. None overlap or leave the widget, and those without enough room are left out. */
export function placeBlooms(width: number, height: number, heats: readonly number[]): Bloom[] {
  const header = headerOf(height)
  const room = height - header - FOOTER
  const wide = width / room > 1.9
  const spots = PLACES[wide ? 'wide' : 'square']
  const largest = Math.min(wide ? width * 0.19 : width * 0.27, room * (wide ? 0.56 : 0.4))
  const most = Math.max(...heats, 0.01)
  const blooms = heats.slice(0, spots.length).map((heat, i): Bloom => {
    const [x, y] = spots[i]!
    return { x: x * width, y: header + y * room, r: largest * (0.5 + 0.5 * (heat / most)), heat }
  })

  // Shrink together until they fit, so their sizes can still be compared.
  const fits = (scale: number) =>
    blooms.every(
      (a, i) =>
        a.y - a.r * scale >= header - 6 &&
        a.y + a.r * scale <= height - 4 &&
        a.x - a.r * scale * HEX_RATIO >= 6 &&
        a.x + a.r * scale * HEX_RATIO <= width - 6 &&
        blooms.slice(i + 1).every((b) => Math.hypot(a.x - b.x, a.y - b.y) >= (a.r + b.r) * scale * 0.95 + 4),
    )
  let scale = 1
  while (scale > 0.4 && !fits(scale)) scale -= 0.04
  return blooms.map((b) => ({ ...b, r: b.r * scale })).filter((b, i) => i === 0 || b.r >= SMALLEST)
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** The heat ramp without steps, mixed into the colour of a cold tile. */
function glow(warm: number, tile: string): string {
  const h = Math.min(0.95, 0.2 + warm * 0.75)
  const i = Math.max(
    0,
    heatRamp.findLastIndex(({ stop }) => stop <= h),
  )
  const [from, to] = [heatRamp[i]!, heatRamp[Math.min(i + 1, heatRamp.length - 1)]!]
  const along = to.stop > from.stop ? (h - from.stop) / (to.stop - from.stop) : 0
  const cold = channels(tile)
  const end = channels(to.color)
  const share = Math.min(1, warm * 1.7)
  const mixed = channels(from.color).map((c, n) => cold[n]! + (c + (end[n]! - c) * along - cold[n]!) * share)
  return `#${mixed.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`
}

const round = (n: number) => Math.round(n * 100) / 100

/** Warmth of a tile: that of the nearest hexagon, fading with distance. */
function warmth(x: number, y: number, blooms: readonly Bloom[]): number {
  return blooms.reduce((most, b) => {
    const away = Math.max(0, Math.hypot(x - b.x, y - b.y) - b.r)
    const reach = REACH * (0.45 + 0.55 * b.heat)
    return Math.max(most, b.heat * Math.max(0, 1 - away / reach) ** 1.5)
  }, 0)
}

/** The whole picture as SVG. The words are put on top by Android, so they follow the font size of the phone. */
export function drawField(width: number, height: number, blooms: readonly Bloom[], look: Look): string {
  const { tile, ash } = LOOKS[look]
  const stepX = (TILE * 2 + GAP) * HEX_RATIO
  const stepY = (TILE * 2 + GAP) * 0.75
  const tiles: string[] = []
  for (let row = 0; row * stepY <= height + TILE; row++) {
    for (let col = 0; col * stepX <= width + stepX; col++) {
      const x = col * stepX + (row % 2 ? stepX / 2 : 0)
      const y = row * stepY
      // Nothing under the words at the top or the big hexagons.
      if (y - TILE < headerOf(height) - 8 || blooms.some((b) => Math.hypot(x - b.x, y - b.y) < b.r + TILE * 0.55))
        continue
      // A little uneven, like a real thermal picture.
      const warm = warmth(x, y, blooms) * (1 - ((row * 7 + col * 13) % 5) * 0.05)
      tiles.push(`<polygon points="${hexPoints(round(x), round(y), TILE - 1)}" fill="${glow(warm, tile)}"/>`)
    }
  }
  const large = blooms.map(({ x, y, r, heat }) => {
    const color = heat > 0 ? heatColor(heat) : ash
    const corner = Math.max(6, r * 0.16)
    return `<polygon points="${hexPoints(round(x), round(y), r - corner / 2)}" fill="${color}" stroke="${color}" stroke-width="${round(corner)}" stroke-linejoin="round"/>`
  })
  const [w, h] = [round(width), round(height)]
  // Cut to the rounded corners here: Android only rounds the background, not what lies on it.
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
    `<defs><clipPath id="c"><rect width="${w}" height="${h}" rx="${CORNER}" ry="${CORNER}"/></clipPath></defs>` +
    `<g clip-path="url(#c)">${tiles.join('')}${large.join('')}</g></svg>`
  )
}
