import type { FeatureCollection, Polygon } from 'geojson'
import { cellToBoundary, cellToLatLng } from 'h3-js'
import type { HeatCell } from '@/src/api/schemas'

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

/** Bigger cells need taller pillars to look the same from further away. Each H3 step is about 2.6 times wider. */
const heightScale = (cell: string) => 2.6 ** (7 - parseInt(cell[1] ?? '7', 16))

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
        height: (MIN_HEIGHT_M + cell.h * (MAX_HEIGHT_M - MIN_HEIGHT_M)) * heightScale(cell.id),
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
