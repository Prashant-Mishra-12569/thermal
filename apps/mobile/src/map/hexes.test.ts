import { cellToLatLng, cellToParent, gridDisk, gridRing, latLngToCell } from 'h3-js'
import { describe, expect, it } from 'vitest'
import type { HeatCell } from '@/src/api/schemas'
import { motion } from '@/src/theme/tokens'
import { cellAt, growGroups, toFeatures } from './hexes'

const HOME = latLngToCell(19.076, 72.8777, 7)
const heat = (id: string, h = 0.5): HeatCell => ({ id, h, people: 5, buyers: 3 })
const at = (id: string): [number, number] => {
  const [lat, lng] = cellToLatLng(id)
  return [lng, lat]
}

describe('cellAt', () => {
  const flat = { zoom: 11, pitch: 0 }

  it('finds the hexagon that was touched, and nothing next to it', () => {
    const cells = gridDisk(HOME, 1).map((id) => heat(id))
    for (const { id } of cells) expect(cellAt({ ...flat, lngLat: at(id) }, cells)?.id).toBe(id)
    expect(cellAt({ ...flat, lngLat: [72.8777, 19.6] }, cells)).toBeNull()
    expect(cellAt({ ...flat, lngLat: at(HOME) }, [])).toBeNull()
  })

  it('finds a tilted pillar by its top, which hides the ground behind it', () => {
    const [lng, lat] = at(HOME)
    // The top of a 600 m pillar seen at 60 degrees covers ground about 1 km further north.
    const top: [number, number] = [lng, lat + 1500 / 111_320]
    const behind = latLngToCell(top[1], top[0], 7)
    expect(behind).not.toBe(HOME)
    const cells = [heat(HOME, 1), heat(behind, 0)]
    expect(cellAt({ lngLat: top, zoom: 11, pitch: 60 }, cells)?.id).toBe(HOME)
    expect(cellAt({ lngLat: top, zoom: 11, pitch: 0 }, cells)?.id).toBe(behind)
    // A low tile hides nothing.
    expect(cellAt({ lngLat: top, zoom: 11, pitch: 60 }, [heat(HOME, 0), heat(behind, 0)])?.id).toBe(behind)
  })

  it('lets a finger hit a hexagon that is only a few pixels wide', () => {
    const cell = cellToParent(HOME, 4)
    const [lng, lat] = at(cell)
    const press = { lngLat: [lng + 2, lat] as const, pitch: 0 }
    expect(cellAt({ ...press, zoom: 2 }, [heat(cell)])?.id).toBe(cell)
    expect(cellAt({ ...press, zoom: 8 }, [heat(cell)])).toBeNull()
  })
})

describe('growGroups', () => {
  const cells = gridDisk(HOME, 11).map((id, i) => heat(id, (i % 11) / 10))

  it('keeps every hexagon once, in at most 33 layers', () => {
    const groups = growGroups(cells, at(HOME))
    expect(cells).toHaveLength(397)
    expect(groups.length).toBeLessThanOrEqual(33)
    expect(groups.flatMap((g) => g.cells).sort()).toEqual(cells.map((c) => c.id).sort())
  })

  it('starts near the user, and rises to the same height the map keeps', () => {
    const groups = growGroups(cells, at(HOME))
    const groupOf = (id: string) => groups.find((g) => g.cells.includes(id))!
    expect(groupOf(HOME).delay).toBe(0)
    for (const id of gridRing(HOME, 11)) expect(groupOf(id).delay).toBe(2 * motion.hexGrow.stagger)
    for (const { properties } of toFeatures(cells).features) {
      expect(groupOf(properties.id).height).toBeCloseTo(properties.height)
    }
  })
})
