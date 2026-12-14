import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, within } from '@testing-library/react-native'
import { cellToLatLng, cellToParent, gridDisk, latLngToCell } from 'h3-js'
import { AccessibilityInfo, BackHandler, StyleSheet, type TextStyle } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MapScreen from '@/app/map'
import { ApiError } from '@/src/api/errors'
import type { Heat, HeatCell } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { useSaved } from '@/src/saved/store'
import { useApp } from '@/src/state/app-store'
import { snapToIndex } from '@/src/test/bottom-sheet'
import { camera } from '@/src/test/map'
import { colors } from '@/src/theme/tokens'

vi.mock('@maplibre/maplibre-react-native', async () => (await import('@/src/test/map')).mapMock)
vi.mock('@gorhom/bottom-sheet', async () => (await import('@/src/test/bottom-sheet')).bottomSheetMock)
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-haptics', () => ({ selectionAsync: async () => undefined }))
vi.mock('@/src/heat/use-check-in', () => ({ useCheckIn: () => undefined }))
const nav = vi.hoisted(() => ({ router: { push: vi.fn() }, focused: true }))
vi.mock('expo-router', () => ({ useRouter: () => nav.router, useIsFocused: () => nav.focused }))
const fake = vi.hoisted(() => ({ heat: vi.fn(), trending: vi.fn(), map: { open: vi.fn() } }))
vi.mock('@/src/services', () => ({ api: fake }))

const NOW = 1_800_000_000
const HOME = latLngToCell(19.076, 72.8777, 7)
const CELLS: HeatCell[] = gridDisk(HOME, 1)
  .slice(0, 4)
  .map((id, i) => ({ id, h: [0.9, 0.4, 0.2, 0][i]!, people: 14 - i, buyers: [9, 4, 3, null][i]! }))
const [HOT, WARM, , COLD] = CELLS as [HeatCell, HeatCell, HeatCell, HeatCell]
const token = (mint: string, symbol: string) => ({
  mint,
  symbol,
  name: null,
  image: null,
  price: 1,
  change24h: 2,
  buyers: 11,
  trend: copy.heat.trend.up,
})
const HEAT: Heat = { cells: CELLS, hot: [token('A', 'JUP')], people: 14, area: 'near', updatedAt: NOW - 30 }
const SAMPLE: Heat = { ...HEAT, cells: [], people: null, area: 'all', source: 'seeker-sample', sampleSize: 150 }

let client: QueryClient
const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(10)))
}

async function open() {
  const screen = await render(
    <QueryClientProvider client={client}>
      <MapScreen />
    </QueryClientProvider>,
  )
  await settle()
  const map = () => screen.getByTestId('map')
  return {
    screen,
    /** Touches the ground at the middle of a hexagon, or at [lng, lat]. */
    touch: (where: string | [number, number]) => {
      const lngLat = typeof where === 'string' ? cellToLatLng(where).toReversed() : where
      return act(async () => map().props.onPress({ nativeEvent: { lngLat } }))
    },
    zoomTo: async (zoom: number) => {
      await act(async () => map().props.onRegionDidChange({ nativeEvent: { center: [0, 0], zoom, pitch: 0 } }))
      await settle()
    },
    drawn: () => screen.getByTestId('source-heat').props.data.features.length as number,
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW * 1000 })
  vi.clearAllMocks()
  nav.focused = true
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  useApp.setState({
    session: { address: 'A', tier: 'wallet' },
    area: { source: 'shared', cell: HOME },
    scope: 'near',
    window: '24h',
    ghost: false,
    mapAgreed: false,
  })
  useSaved.setState({ heat: [], tokens: [], trending: null })
  fake.heat.mockResolvedValue(HEAT)
  fake.trending.mockResolvedValue({ pools: [], updatedAt: NOW })
})
afterEach(async () => {
  await cleanup()
  client.clear()
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('touching a hexagon', () => {
  it('shows what is known about that area, and a way back', async () => {
    const { screen, touch } = await open()
    expect(screen.getByText('JUP')).toBeTruthy()
    await touch(HOT.id)
    expect(screen.getByRole('header', { name: copy.area.title })).toBeTruthy()
    expect(screen.getByText('About 5 km² · last 24h')).toBeTruthy()
    expect(screen.getByLabelText('14 people here')).toBeTruthy()
    expect(screen.getByLabelText('9 bought something in the last 24 hours')).toBeTruthy()
    expect(screen.getByText(copy.area.warmth.warmest)).toBeTruthy()
    expect(snapToIndex).toHaveBeenLastCalledWith(1)
    // The server does not say which tokens belong to an area, so none are shown.
    expect(screen.queryByText('JUP')).toBeNull()

    const back = screen.getByRole('button', { name: copy.area.back })
    expect(StyleSheet.flatten(back.props.style).minHeight).toBeGreaterThanOrEqual(48)
    await fireEvent.press(back)
    expect(screen.getByText('JUP')).toBeTruthy()
  })

  it('says it in words when fewer than three bought', async () => {
    const { screen, touch } = await open()
    await touch(COLD.id)
    expect(screen.getByText('Fewer than 3')).toBeTruthy()
    expect(screen.getByText(copy.area.warmth.quiet)).toBeTruthy()
    expect(screen.queryByText(/null|NaN|undefined/)).toBeNull()
  })

  it('goes to another area, and closes when the map next to them is touched', async () => {
    const { screen, touch } = await open()
    await touch(WARM.id)
    expect(screen.getByText(copy.area.warmth.middle(2, 3))).toBeTruthy()
    await touch(HOT.id)
    expect(screen.getByText(copy.area.warmth.warmest)).toBeTruthy()
    await touch([0, 0])
    expect(screen.getByText('JUP')).toBeTruthy()
  })

  it('closes with the back button of the phone, but only while the map is in front', async () => {
    const remove = vi.fn()
    const add = vi.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove })
    const { screen, touch } = await open()
    expect(add).not.toHaveBeenCalled()
    await touch(HOT.id)
    expect(add).toHaveBeenCalledOnce()
    await act(async () => void expect((add.mock.calls[0]![1] as () => boolean)()).toBe(true))
    expect(screen.getByText('JUP')).toBeTruthy()
    expect(remove).toHaveBeenCalled()
    add.mockClear()
    nav.focused = false
    await touch(HOT.id)
    expect(add).not.toHaveBeenCalled()
  })

  it('keeps the hexagon while zooming, and follows the zoom again afterwards', async () => {
    const { screen, touch, zoomTo } = await open()
    await touch(HOT.id)
    fake.heat.mockClear()
    await zoomTo(4)
    expect(fake.heat).not.toHaveBeenCalled()
    expect(screen.getByText(copy.area.title)).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: copy.area.back }))
    await settle()
    expect(fake.heat).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 5 }))
  })

  it('goes back to the list when the area has become too quiet to show', async () => {
    const { screen, touch } = await open()
    await touch(HOT.id)
    fake.heat.mockResolvedValue({ ...HEAT, cells: [WARM] })
    await act(async () => void (await vi.advanceTimersByTimeAsync(61_000)))
    expect(screen.queryByText(copy.area.title)).toBeNull()
    expect(screen.getByText('JUP')).toBeTruthy()
  })

  it('can be reached with a screen reader, which cannot touch the map', async () => {
    vi.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true)
    const say = vi.spyOn(AccessibilityInfo, 'announceForAccessibility').mockReturnValue(undefined)
    const { screen } = await open()
    await fireEvent.press(screen.getByRole('button', { name: copy.area.explore }))
    expect(say).toHaveBeenLastCalledWith(
      'This area. 14 people here. 9 bought something in the last 24 hours. The warmest area on the map.',
    )
    await fireEvent.press(screen.getByRole('button', { name: copy.area.next }))
    expect(say.mock.lastCall![0]).toContain('13 people here')
    for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByRole('button', { name: copy.area.next }))
    expect(say.mock.lastCall![0]).toContain('14 people here')
  })

  it('knows bigger hexagons', async () => {
    const id = cellToParent(HOME, 5)
    fake.heat.mockResolvedValue({ ...HEAT, cells: [{ ...HOT, id }] })
    const { screen, touch } = await open()
    await touch(id)
    expect(screen.getByText('About 250 km² · last 24h')).toBeTruthy()
    expect(screen.getByText(copy.area.warmth.only)).toBeTruthy()
  })
})

describe('back to my area', () => {
  const moveTo = (screen: Awaited<ReturnType<typeof open>>['screen'], center: number[], zoom: number) =>
    act(async () => screen.getByTestId('map').props.onRegionDidChange({ nativeEvent: { center, zoom, pitch: 45 } }))
  const flights = () => [...camera.flyTo.mock.calls, ...camera.jumpTo.mock.calls].map(([to]) => to)
  const home = cellToLatLng(HOME).toReversed()

  it('flies home from anywhere, and closer when already there', async () => {
    const { screen } = await open()
    await act(async () => screen.getByTestId('map').props.onDidFinishLoadingStyle())
    await moveTo(screen, [0, 0], 4)
    camera.flyTo.mockClear()
    camera.jumpTo.mockClear()
    const button = screen.getByRole('button', { name: copy.heat.locate.shared })
    await fireEvent.press(button)
    expect(flights()).toEqual([expect.objectContaining({ center: home, zoom: 9.5 })])
    await moveTo(screen, home, 9.5)
    await fireEvent.press(button)
    expect(flights().at(-1)).toMatchObject({ center: home, zoom: 12 })
  })

  it('says which city it goes to, and asks for the area when there is none', async () => {
    useApp.setState({ area: { source: 'city', cell: HOME, name: 'Goa' } })
    const { screen } = await open()
    expect(screen.getByRole('button', { name: 'Back to Goa' })).toBeTruthy()
    await act(async () => useApp.setState({ area: null }))
    await fireEvent.press(screen.getByRole('button', { name: copy.heat.locate.none }))
    expect(nav.router.push).toHaveBeenCalledWith('/location')
  })
})

describe('where the numbers come from', () => {
  beforeEach(() => useApp.setState({ scope: 'all' }))

  it('says it is a sample, and never that these people are on Thermal or nearby', async () => {
    fake.heat.mockResolvedValue(SAMPLE)
    const { screen } = await open()
    expect(screen.getByText('Public trades of 150 sampled Seeker owners')).toBeTruthy()
    expect(screen.getByText(copy.heat.sample.note)).toBeTruthy()
    expect(screen.getByText(`11 in the sample · ${copy.heat.trend.up}`)).toBeTruthy()
    for (const claim of [copy.heat.footer, copy.heat.title, /verified/i, /\d (people|person)/, /\d buyers/]) {
      expect(screen.queryByText(claim)).toBeNull()
    }
  })

  it('also when the sample has nothing to show, or the server leaves out its size', async () => {
    fake.heat.mockResolvedValue({ ...SAMPLE, hot: [], sampleSize: undefined })
    const { screen } = await open()
    expect(screen.getByText('Public trades of sampled Seeker owners')).toBeTruthy()
    expect(screen.getByText(copy.heat.sample.empty)).toBeTruthy()
    expect(screen.queryByText(copy.heat.allEmpty.body)).toBeNull()
  })

  it.each([undefined, 'community'] as const)('says people for source %s', async (source) => {
    fake.heat.mockResolvedValue({ ...HEAT, area: 'all', source })
    const { screen } = await open()
    expect(screen.getByText(copy.heat.subtitle(copy.heat.everywhere, '24h', 14))).toBeTruthy()
    expect(screen.getByText(`11 buyers · ${copy.heat.trend.up}`)).toBeTruthy()
    expect(screen.queryByText(/sample/)).toBeNull()
  })
})

describe('saved data and no network', () => {
  const saveHeat = (over: object = {}) =>
    useSaved.getState().keepHeat({
      at: Date.now(),
      scope: 'near',
      window: '24h',
      cell: HOME,
      zoom: 11,
      data: { ...HEAT, updatedAt: NOW - 720 },
      ...over,
    })
  const offline = () => act(async () => onlineManager.setOnline(false))

  it('shows the saved map at once with its age, then the new one', async () => {
    saveHeat()
    let answer: (heat: Heat) => void = () => undefined
    fake.heat.mockReturnValue(new Promise<Heat>((resolve) => (answer = resolve)))
    const { screen, drawn } = await open()
    expect(screen.getByText('JUP')).toBeTruthy()
    expect(drawn()).toBe(CELLS.length)
    expect(screen.getByText('Updated 12 min ago')).toBeTruthy()
    await act(async () => answer({ ...HEAT, hot: [token('B', 'BONK')] }))
    await settle()
    expect(screen.getByText('BONK')).toBeTruthy()
    expect(screen.queryByText(/^Updated/)).toBeNull()
    expect(useSaved.getState().heat[0]!.data.hot[0]!.symbol).toBe('BONK')
  })

  it('stays useful offline, and says so', async () => {
    saveHeat()
    onlineManager.setOnline(false)
    const { screen, touch } = await open()
    expect(screen.getByLabelText("You're offline. Showing what we saw 12 min ago.")).toBeTruthy()
    expect(screen.getByText('JUP')).toBeTruthy()
    expect(fake.heat).not.toHaveBeenCalled()
    await touch(HOT.id)
    expect(screen.getByLabelText('14 people here')).toBeTruthy()

    await act(async () => onlineManager.setOnline(true))
    await settle()
    expect(fake.heat).toHaveBeenCalled()
    expect(screen.queryByText(/offline/)).toBeNull()
  })

  it('does not show one time window as another while offline', async () => {
    const { screen, drawn } = await open()
    await offline()
    expect(screen.getByText('JUP')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: copy.heat.windowLabel['7d'] }))
    await settle()
    expect(screen.queryByText('JUP')).toBeNull()
    expect(drawn()).toBe(0)
    expect(screen.getByText(copy.states.offlineBody)).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: copy.heat.windowLabel['24h'] }))
    expect(screen.getByText('JUP')).toBeTruthy()
  })

  it('keeps the saved map when the server cannot be reached, with a way to try again', async () => {
    saveHeat()
    fake.heat.mockRejectedValue(new ApiError('NETWORK'))
    const { screen } = await open()
    const notice = screen.getByRole('alert', { name: copy.heat.stale('12 min ago') })
    expect(within(notice).getByText(copy.heat.stale('12 min ago'))).toBeTruthy()
    expect(screen.getByText('JUP')).toBeTruthy()
    expect(screen.queryByText(/^Updated/)).toBeNull()
  })

  it('does not keep the map of an area the user has just deleted', async () => {
    let answer: (heat: Heat) => void = () => undefined
    fake.heat.mockReturnValue(new Promise<Heat>((resolve) => (answer = resolve)))
    await open()
    await act(async () => useApp.getState().forgetEverything())
    await act(async () => answer(HEAT))
    await settle()
    expect(useSaved.getState().heat).toEqual([])
  })
})

describe('share to see', () => {
  const LOCKED = (reason: 'share' | 'notice' | 'paused', until: number | null = null): Heat => ({
    ...HEAT,
    cells: [],
    hot: [],
    people: null,
    locked: { reason, until },
  })
  beforeEach(() => fake.map.open.mockResolvedValue({ open: true, until: NOW + 86_400 }))

  it('says that buys count before the map opens, and opens it on a tap', async () => {
    fake.heat.mockResolvedValue(LOCKED('notice'))
    const { screen } = await open()
    expect(screen.getByText(copy.heat.lock.notice.body)).toBeTruthy()
    expect(screen.queryByText('JUP')).toBeNull()
    expect(fake.map.open).not.toHaveBeenCalled()
    fake.heat.mockResolvedValue(HEAT)
    await act(async () => fireEvent.press(screen.getByText(copy.heat.lock.notice.action)))
    await settle()
    expect(useApp.getState().mapAgreed).toBe(true)
    expect(fake.map.open).toHaveBeenCalledTimes(1)
    expect(screen.getByText('JUP')).toBeTruthy()
    expect(screen.queryByText(copy.heat.lock.notice.body)).toBeNull()
  })

  it('opens again by itself once the user agreed', async () => {
    useApp.setState({ mapAgreed: true })
    fake.heat.mockResolvedValueOnce(LOCKED('notice')).mockResolvedValue(HEAT)
    const { screen } = await open()
    await settle()
    expect(fake.map.open).toHaveBeenCalledTimes(1)
    expect(screen.getByText('JUP')).toBeTruthy()
  })

  it('stays closed after ghost mode, and says until when', async () => {
    useApp.setState({ mapAgreed: true })
    fake.heat.mockResolvedValue(LOCKED('paused', NOW + 3600))
    const { screen } = await open()
    expect(screen.getByText(copy.heat.lock.paused.title)).toBeTruthy()
    expect(screen.getByText(/stays closed until today at/)).toBeTruthy()
    expect(fake.map.open).not.toHaveBeenCalled()
  })

  it('shows the one step that opens it', async () => {
    useApp.setState({ ghost: true })
    fake.heat.mockResolvedValue(LOCKED('share'))
    const { screen } = await open()
    expect(screen.getByText(copy.heat.lock.ghost.title)).toBeTruthy()
    fireEvent.press(screen.getByText(copy.heat.lock.ghost.action))
    expect(nav.router.push).toHaveBeenCalledWith('/settings')
    expect(fake.map.open).not.toHaveBeenCalled()
  })

  it('asks someone who is not signed in to connect first', async () => {
    useApp.setState({ session: null })
    fake.heat.mockResolvedValue(LOCKED('share'))
    const { screen } = await open()
    expect(screen.getByText(copy.heat.lock.share.title)).toBeTruthy()
    expect(screen.getByText(copy.heat.nudge.wallet.title)).toBeTruthy()
    expect(fake.map.open).not.toHaveBeenCalled()
  })

  it('still shows what Seeker owners buy everywhere, without places', async () => {
    useApp.setState({ scope: 'all' })
    fake.heat.mockResolvedValue({ ...SAMPLE, locked: { reason: 'share', until: null } })
    const { screen, drawn } = await open()
    expect(screen.getByText('JUP')).toBeTruthy()
    expect(screen.getByText(copy.heat.lock.places)).toBeTruthy()
    expect(drawn()).toBe(0)
  })
})

it('never sets words in the lightest ink', async () => {
  onlineManager.setOnline(false)
  const { screen, touch } = await open()
  const inks = () =>
    screen.getAllByText(/./).map((text) => StyleSheet.flatten<TextStyle>(text.props.style as TextStyle)?.color)
  expect(inks()).not.toContain(colors.ink3)
  await act(async () => onlineManager.setOnline(true))
  await settle()
  await touch(HOT.id)
  expect(inks()).not.toContain(colors.ink3)
})
