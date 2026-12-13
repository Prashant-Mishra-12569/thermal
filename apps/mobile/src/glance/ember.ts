import { HEX_RATIO, hexPoints } from '@/src/theme/hex-shape'
import { colors } from '@/src/theme/tokens'
import { picture, round, stops } from './field'

/** The small widget: a glowing surface with one place for every person asked. Those who bought it are lit. */

const MOST = 400

/**
 * Which places light up: the ones around one spot right of the number, with a few strays, so it looks like heat
 * spreading. Which place says nothing about who.
 */
export function litPlaces(places: readonly { x: number; y: number }[], lit: number, width: number, height: number) {
  const distance = ({ x, y }: { x: number; y: number }, i: number) =>
    Math.hypot(x - width * 0.74, y - height * 0.44) * (1 + (((i * 37) % 11) / 11) * 0.45)
  return new Set(
    places
      .map((place, i) => ({ i, d: distance(place, i) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, lit)
      .map(({ i }) => i),
  )
}

/** As many places as people, filling the widget from edge to edge. */
export function placesFor(width: number, height: number, people: number) {
  const count = Math.min(MOST, Math.max(40, people))
  const r = Math.sqrt((width * height) / count / (3 * HEX_RATIO))
  const stepX = r * 2 * HEX_RATIO
  const places: { x: number; y: number }[] = []
  for (let row = 0; row * r * 1.5 < height + r; row++)
    for (let col = 0; col * stepX < width + stepX; col++)
      places.push({ x: col * stepX + (row % 2 ? stepX / 2 : 0), y: row * r * 1.5 })
  return { r, places }
}

export function drawEmber(width: number, height: number, buyers: number | null, people: number): string {
  const { r, places } = placesFor(width, height, people)
  // Never under the words.
  const inside = places.filter(
    ({ x, y }) => x > width * 0.46 && x < width - r && y > 38 + r && y < height - 58 - r * 0.5,
  )
  const lit = litPlaces(inside, buyers ?? 0, width, height)
  const bright = new Set([...lit].map((i) => inside[i]))
  const tiles = places.map(
    (place) =>
      `<polygon points="${hexPoints(round(place.x), round(place.y), round(r * 0.88))}" ` +
      (bright.has(place) ? `fill="${colors.markCore}" fill-opacity="0.95"/>` : `fill="#ffffff" fill-opacity="0.07"/>`),
  )
  const [w, h] = [round(width), round(height)]
  return picture(
    width,
    height,
    `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${w}" y2="${h}">` +
      stops([
        [0, '#FFB36B'],
        [0.45, colors.heat3],
        [1, colors.heat4],
      ]) +
      `</linearGradient><radialGradient id="s" gradientUnits="userSpaceOnUse" cx="${w}" cy="${h}" r="${round(Math.max(w, h) * 0.75)}">` +
      stops([
        [0, colors.heat5, 0.75],
        [1, colors.heat4, 0],
      ]) +
      `</radialGradient>`,
    `<rect width="${w}" height="${h}" fill="url(#g)"/><rect width="${w}" height="${h}" fill="url(#s)"/>${tiles.join('')}`,
  )
}
