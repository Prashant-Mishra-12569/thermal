import type { FeatureCollection, Polygon } from 'geojson'
import { cellToBoundary, cellToLatLng, getResolution, greatCircleDistance, latLngToCell } from 'h3-js'
import type { HeatCell } from '@/src/api/schemas'
import { motion } from '@/src/theme/tokens'

/** Soft pillars when the map is tilted. */
const MAX_HEIGHT_M = 600
// People but no visible buying still gets a low, pale tile.
const MIN_HEIGHT_M = 30

export interface HexProperties {
  id: string
  h: number
  height: number
  people: number
  buyers: number | null
}

const METRES_PER_DEGREE = 111_320
const EARTH_M = 40_075_017
/** Half of a comfortable touch target, in dp. */
const FINGER = 24

/** Bigger cells need taller pillars to look the same from further away. Each H3 step is about 2.6 times wider. */
const heightScale = (cell: string) => 2.6 ** (7 - parseInt(cell[1] ?? '7', 16))

const heightOf = (cell: HeatCell) => (MIN_HEIGHT_M + cell.h * (MAX_HEIGHT_M - MIN_HEIGHT_M)) * heightScale(cell.id)

export function toFeatures(cells: readonly HeatCell[]): FeatureCollection<Polygon, HexProperties> {
  return {
    type: 'FeatureCollection',
    features: cells.map((cell) => ({
      type: 'Feature',
      id: cell.id,
      geometry: { type: 'Polygon', coordinates: [cellToBoundary(cell.id, true)] },
      properties: {
        id: cell.id,
        h: cell.h,
        height: heightOf(cell),
        people: cell.people,
        buyers: cell.buyers,
      },
    })),
  }
}

/** Centre of a hexagon as [lng, lat]. This is all the map ever knows about where you are. */
export function cellCenter(cell: string): [number, number] {
  const [lat, lng] = cellToLatLng(cell)
  return [lng, lat]
}

/** One zoom value per hexagon size, so panning does not refetch. Matches the server's steps. */
export function zoomStep(zoom: number): 5 | 8 | 10 | 11 {
  const z = Math.floor(zoom)
  return z <= 5 ? 5 : z <= 8 ? 8 : z <= 10 ? 10 : 11
}

export interface MapPress {
  lngLat: readonly [lng: number, lat: number]
  zoom: number
  /** Degrees from looking straight down. */
  pitch: number
}

/**
 * The hexagon under a finger, or null. The map only tells which ground was touched, but a tilted pillar hides the
 * ground behind it. So this walks from the touched ground towards the viewer and takes the first pillar in the way.
 * The map is never rotated, so that is always south. Tiny hexagons can be hit from a finger's width away.
 */
export function cellAt({ lngLat: [lng, lat], zoom, pitch }: MapPress, cells: readonly HeatCell[]): HeatCell | null {
  const first = cells[0]
  if (!first) return null
  const res = getResolution(first.id)
  const byId = new Map(cells.map((cell) => [cell.id, cell]))
  const lean = Math.tan((pitch * Math.PI) / 180)
  const farthest = Math.max(...cells.map(heightOf)) * lean
  const STEPS = 24
  for (let step = STEPS; step >= 0; step--) {
    const south = (farthest * step) / STEPS
    const cell = byId.get(latLngToCell(Math.max(-90, lat - south / METRES_PER_DEGREE), lng, res))
    if (cell && heightOf(cell) * lean >= south) return cell
  }
  const metresPerDp = (EARTH_M * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom)
  const [near] = byDistance(cells, [lng, lat])
  return near && near.km * 1000 <= FINGER * metresPerDp ? near.cell : null
}

function byDistance(cells: readonly HeatCell[], [lng, lat]: readonly [number, number]) {
  return cells
    .map((cell) => ({ cell, km: greatCircleDistance(cellToLatLng(cell.id), [lat, lng], 'km') }))
    .sort((a, b) => a.km - b.km)
}

/** Hexagons that rise together: the same final height, and about as far from the user. */
export interface GrowGroup {
  id: string
  /** Ms before this group starts. */
  delay: number
  height: number
  cells: string[]
}

/**
 * The map can only animate a height that is one number for a whole layer, so hexagons are grouped by height.
 * Heat comes in steps of 0.1 and there are three waves, so there are never more than 33 groups.
 */
export function growGroups(cells: readonly HeatCell[], from: readonly [number, number] | null): GrowGroup[] {
  const ordered = from ? byDistance(cells, from).map(({ cell }) => cell) : cells
  const groups = new Map<string, GrowGroup>()
  ordered.forEach((cell, i) => {
    const wave = Math.floor((i * motion.hexGrow.waves) / ordered.length)
    const level = Math.round(cell.h * 10)
    const id = `${wave}-${level}`
    const group = groups.get(id)
    if (group) group.cells.push(cell.id)
    else {
      const height = heightOf({ ...cell, h: level / 10 })
      groups.set(id, { id, delay: wave * motion.hexGrow.stagger, height, cells: [cell.id] })
    }
  })
  return [...groups.values()]
}
