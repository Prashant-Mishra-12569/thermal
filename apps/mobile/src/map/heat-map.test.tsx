import { act, cleanup, render } from '@testing-library/react-native'
import { gridDisk, latLngToCell } from 'h3-js'
import * as Reanimated from 'react-native-reanimated'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HeatCell } from '@/src/api/schemas'
import { heatOpacity } from '@/src/theme/tokens'
import { camera } from '@/src/test/map'
import { HeatMap, type HeatMapProps } from './heat-map'

vi.mock('@maplibre/maplibre-react-native', async () => (await import('@/src/test/map')).mapMock)

const HOME = latLngToCell(19.076, 72.8777, 7)
const IDS = gridDisk(HOME, 1)
const CELLS: HeatCell[] = IDS.map((id, i) => ({ id, h: i / 10, people: 5, buyers: 3 }))
const PROPS: HeatMapProps = {
  awake: true,
  cell: HOME,
  cells: CELLS,
  onSelect: () => undefined,
  onZoom: () => undefined,
  onThere: () => undefined,
  returning: true,
  selected: null,
  sheetHalf: 400,
  sheetPeek: 150,
  showYou: true,
}

type Paint = Record<string, unknown>
/** In small steps, so each change is drawn before the next timer starts. */
async function tick(ms: number) {
  for (let left = ms; left > 0; left -= 50) {
    await act(async () => void (await vi.advanceTimersByTimeAsync(Math.min(left, 50))))
  }
}

async function open(over: Partial<HeatMapProps> = {}) {
  const screen = await render(<HeatMap {...PROPS} {...over} />)
  const paint = (id: string) => screen.getByTestId(`layer-${id}`).props.paint as Paint
  return {
    screen,
    paint,
    load: () => act(async () => screen.getByTestId('map').props.onDidFinishLoadingStyle()),
    update: (next: Partial<HeatMapProps>) => screen.rerender(<HeatMap {...PROPS} {...over} {...next} />),
    opacity: (id: string) => paint(id)['fill-extrusion-opacity'] as number,
    rising: () => screen.queryAllByTestId(/^layer-heat-rise/).map((layer) => layer.props.paint as Paint),
    data: () => screen.getByTestId('source-heat').props.data as { features: unknown[] },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
})
afterEach(async () => {
  await cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('hexagons rising', () => {
  it('starts flat, then asks the map once for the full height', async () => {
    const map = await open()
    await map.load()
    await tick(1)
    await tick(50)
    expect(map.rising().length).toBeGreaterThan(0)
    for (const paint of map.rising()) expect(paint['fill-extrusion-height']).toBe(0)
    expect(map.opacity('heat-rest')).toBe(0)

    await tick(100)
    expect(map.rising().every((paint) => Number(paint['fill-extrusion-height']) > 0)).toBe(true)
    expect(map.rising()[0]!['fill-extrusion-height-transition']).toMatchObject({ duration: 600 })

    await tick(1200)
    expect(map.rising()).toHaveLength(0)
    expect(map.opacity('heat-rest')).toBe(heatOpacity.rest)
    expect(map.paint('heat-rest')['fill-extrusion-opacity-transition']).toMatchObject({ duration: 0 })
  })

  it('does not start over when new data comes, during or after', async () => {
    const map = await open()
    await map.load()
    await tick(1)
    await tick(150)
    const during = map.data()
    const next = CELLS.slice(1)
    await map.update({ cells: next })
    // The map is not touched in the middle of the movement.
    expect(map.data()).toBe(during)
    await tick(1200)
    expect(map.data().features).toHaveLength(next.length)
    await map.update({ cells: CELLS })
    await tick(2000)
    expect(map.rising()).toHaveLength(0)
    expect(map.data().features).toHaveLength(CELLS.length)
  })

  it('sends the map nothing new when a refresh brings the same cells', async () => {
    const map = await open()
    await map.load()
    await tick(2000)
    const before = map.data()
    await map.update({ cells: CELLS })
    expect(map.data()).toBe(before)
  })

  it('waits for the first hexagons, and for the flight to end', async () => {
    const map = await open({ cells: [], returning: false })
    await map.load()
    expect(camera.flyTo).toHaveBeenCalledOnce()
    await map.update({ cells: CELLS })
    await tick(1000)
    expect(map.rising()).toHaveLength(0)
    await tick(250)
    await tick(1)
    expect(map.rising().length).toBeGreaterThan(0)
  })

  it('shows everything at once when the phone asks for less motion', async () => {
    vi.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true)
    const map = await open({ returning: false })
    expect(map.opacity('heat-rest')).toBe(heatOpacity.rest)
    await map.load()
    expect(camera.flyTo).not.toHaveBeenCalled()
    expect(camera.jumpTo).toHaveBeenCalledOnce()
    await tick(5000)
    expect(map.rising()).toHaveLength(0)
    expect(map.opacity('heat-hottest')).toBe(heatOpacity.rest)
  })
})

describe('breathing', () => {
  const watch = async (map: Awaited<ReturnType<typeof open>>, id: string) => {
    const seen: number[] = []
    for (let i = 0; i < 30; i++) {
      await tick(100)
      seen.push(map.opacity(id))
    }
    return { low: Math.min(...seen), high: Math.max(...seen) }
  }

  it('moves only the three hottest, by 8 percent, without new data', async () => {
    const map = await open()
    await map.load()
    await tick(1)
    await tick(150)
    await tick(1300)
    const before = map.data()
    const { low, high } = await watch(map, 'heat-hottest')
    expect(low).toBeCloseTo(heatOpacity.rest - 0.08)
    expect(high).toBeCloseTo(heatOpacity.rest + 0.08)
    expect(map.opacity('heat-rest')).toBe(heatOpacity.rest)
    expect(map.data()).toBe(before)
    const filter = JSON.stringify(map.screen.getByTestId('layer-heat-hottest').props.filter)
    for (const [i, id] of IDS.entries()) expect(filter.includes(id), id).toBe(i >= IDS.length - 3)
  })

  it('rests while another screen or app is in front', async () => {
    const map = await open({ awake: false })
    await map.load()
    await tick(1500)
    const { low, high } = await watch(map, 'heat-hottest')
    expect([low, high]).toEqual([heatOpacity.rest, heatOpacity.rest])
  })
})

describe('a chosen hexagon', () => {
  it('stays strong while the others fade, and fades back without a jump', async () => {
    const map = await open()
    await map.load()
    await tick(1)
    await tick(150)
    await tick(1300)
    await map.update({ selected: HOME })
    expect(map.opacity('heat-chosen')).toBe(heatOpacity.max)
    expect(map.opacity('heat-rest')).toBe(0.3)
    expect(map.opacity('heat-hottest')).toBe(0.3)
    expect(map.paint('heat-rest')['fill-extrusion-opacity-transition']).toMatchObject({ duration: 300 })
    expect(camera.easeTo).toHaveBeenCalledOnce()
    const filter = map.screen.getByTestId('layer-heat-chosen').props.filter
    await map.update({ selected: null })
    expect(map.opacity('heat-rest')).toBe(heatOpacity.rest)
    expect(map.screen.getByTestId('layer-heat-chosen').props.filter).toEqual(filter)
  })
})
