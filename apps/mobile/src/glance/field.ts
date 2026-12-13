import { HEX_RATIO, hexPoints } from '@/src/theme/hex-shape'
import { colors, heatRamp } from '@/src/theme/tokens'

/** The wide widget as a thermal picture: a honeycomb that grows and warms up around three large hexagons. */

export type Look = 'light' | 'dark'

export const LOOKS = {
  light: {
    ground: colors.paper,
    tile: '#EFE8DD',
    ash: '#B9AFA2',
    line: '#E2DACE',
    words: colors.ink,
    quiet: colors.ink2,
  },
  dark: { ground: '#14100D', tile: '#2A231D', ash: '#8F857A', line: '#3A322B', words: colors.paper, quiet: '#B5ADA3' },
} as const

export interface Bloom {
  x: number
  y: number
  /** Distance from the middle to a tip, in dp. Grows with the number of buyers. */
  r: number
  heat: number
}

/** Room for the title. A low widget gets a smaller one. */
export const headerOf = (height: number): number => (height < 150 ? 27 : 38)
const FOOTER = 12
export const CORNER = 26
const TILE = 8
const GAP = 1.6
/** A cold tile, compared with a warm one. */
const COLD = 0.3
const SMALLEST = 22
/** How far the warmth of a full-size hexagon reaches, in dp. */
const REACH = 96

/** Places in a box of 1 by 1, the hottest first: for a wide widget, and for one that is closer to a square. */
const PLACES = {
  wide: [
    [0.22, 0.5],
    [0.55, 0.42],
    [0.83, 0.56],
  ],
  square: [
    [0.33, 0.47],
    [0.78, 0.27],
    [0.73, 0.76],
  ],
} as const

/** Where the hexagons go. None overlap or leave the widget, and those without enough room are left out. */
export function placeBlooms(width: number, height: number, heats: readonly number[]): Bloom[] {
  const header = headerOf(height)
  const room = height - header - FOOTER
  const wide = width / room > 1.9
  const spots = PLACES[wide ? 'wide' : 'square']
  const largest = Math.min(wide ? width * 0.19 : width * 0.3, room * (wide ? 0.56 : 0.42))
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
  const h = Math.min(0.92, 0.16 + warm * 0.8)
  const i = Math.max(
    0,
    heatRamp.findLastIndex(({ stop }) => stop <= h),
  )
  const [from, to] = [heatRamp[i]!, heatRamp[Math.min(i + 1, heatRamp.length - 1)]!]
  const along = to.stop > from.stop ? (h - from.stop) / (to.stop - from.stop) : 0
  const cold = channels(tile)
  const end = channels(to.color)
  const share = Math.min(1, warm * 2.2)
  const mixed = channels(from.color).map((c, n) => cold[n]! + (c + (end[n]! - c) * along - cold[n]!) * share)
  return `#${mixed.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`
}

export const round = (n: number) => Math.round(n * 100) / 100

/** From the middle of a hexagon to the edge that faces a point, if that edge went through the point. */
const toEdge = (dx: number, dy: number) => Math.max(Math.abs(dx), Math.abs(dx) / 2 + Math.abs(dy) * HEX_RATIO)

/** Warmth of a tile: that of the nearest hexagon, fading with distance. */
function warmth(x: number, y: number, blooms: readonly Bloom[]): number {
  return blooms.reduce((most, b) => {
    const away = Math.max(0, Math.hypot(x - b.x, y - b.y) - b.r)
    const reach = REACH * (0.4 + 0.6 * b.heat)
    return Math.max(most, (0.35 + 0.65 * b.heat) * Math.max(0, 1 - away / reach) ** 1.4)
  }, 0)
}

/** A filled hexagon with soft corners. */
export const softHex = (x: number, y: number, r: number, fill: string, corner = Math.max(6, r * 0.18)): string =>
  `<polygon points="${hexPoints(round(x), round(y), r - corner / 2)}" fill="${fill}" stroke="${fill}" stroke-width="${round(corner)}" stroke-linejoin="round"/>`

/** A picture cut to the rounded corners: Android only rounds the background, not what lies on it. */
export function picture(width: number, height: number, defs: string, body: string): string {
  const [w, h] = [round(width), round(height)]
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
    `<defs><clipPath id="c"><rect width="${w}" height="${h}" rx="${CORNER}" ry="${CORNER}"/></clipPath>${defs}</defs>` +
    `<g clip-path="url(#c)">${body}</g></svg>`
  )
}

export const stops = (colours: readonly (readonly [number, string, number?])[]): string =>
  colours
    .map(([at, colour, alpha = 1]) => `<stop offset="${at}" stop-color="${colour}" stop-opacity="${alpha}"/>`)
    .join('')

/** The whole picture as SVG. The words are put on top by Android, so they follow the font size of the phone. */
export function drawField(width: number, height: number, blooms: readonly Bloom[], look: Look): string {
  const { tile } = LOOKS[look]
  const stepX = (TILE * 2 + GAP) * HEX_RATIO
  const stepY = (TILE * 2 + GAP) * 0.75
  const tiles: string[] = []
  for (let row = 0; row * stepY <= height + TILE; row++) {
    for (let col = 0; col * stepX <= width + stepX; col++) {
      const x = col * stepX + (row % 2 ? stepX / 2 : 0)
      const y = row * stepY
      // Nothing under the words at the top or the big hexagons.
      if (y - TILE < headerOf(height) - 8 || blooms.some((b) => toEdge(x - b.x, y - b.y) < b.r * HEX_RATIO + TILE))
        continue
      // A little uneven, like a real thermal picture.
      const warm = warmth(x, y, blooms) * (1 - ((row * 7 + col * 13) % 5) * 0.05)
      // Cold tiles are small, so the heat seems to swell.
      const r = TILE * Math.min(1, COLD + warm * 1.15)
      tiles.push(`<polygon points="${hexPoints(round(x), round(y), round(r))}" fill="${glow(warm, tile)}"/>`)
    }
  }
  const large = blooms.map(({ x, y, r }, i) => softHex(x, y, r, `url(#b${i})`))
  const fills = blooms.map(
    ({ x, y, r, heat }, i) =>
      // Lit from the top left, with the deepest colour at the far edge.
      `<radialGradient id="b${i}" gradientUnits="userSpaceOnUse" cx="${round(x - r * 0.35)}" cy="${round(y - r * 0.5)}" r="${round(r * 1.7)}">` +
      stops(
        heat > 0.6
          ? [
              [0, colors.heat2],
              [0.45, colors.heat3],
              [1, colors.heat4],
            ]
          : [
              [0, colors.heat1],
              [0.5, colors.heat2],
              [1, colors.heat3],
            ],
      ) +
      `</radialGradient>`,
  )
  return picture(width, height, fills.join(''), tiles.join('') + large.join(''))
}
