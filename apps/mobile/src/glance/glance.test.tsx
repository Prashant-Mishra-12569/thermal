import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Heat, Room } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { useApp } from '@/src/state/app-store'
import { lookForLeaving, lookForSpike, refreshWidgets, turnOffAlerts, turnOnAlerts } from './background'
import { drawField, headerOf, placeBlooms } from './field'
import { loadGlance, type Glance } from './glance'
import { findSpike, isQuietHour, mayTell } from './spike'
import { litPlaces, placesFor } from './ember'
import { COINS_WIDGET, glanceWidget, HOTTEST_WIDGET, WIDGET_NAME } from './widget'

const fake = vi.hoisted(() => ({ heat: vi.fn(), trending: vi.fn(), coins: vi.fn() }))
vi.mock('@/src/services', () => ({ api: fake }))
const phone = vi.hoisted(() => ({
  schedule: vi.fn(async (_: unknown) => 'id'),
  channel: vi.fn(async () => null),
  permission: vi.fn(async () => ({ granted: true })),
  register: vi.fn(async () => undefined),
  unregister: vi.fn(async () => undefined),
  registered: vi.fn(async () => true),
  widgets: vi.fn(async (name: string) => (name === 'HotNearYou' ? [{ height: 180 }] : []) as unknown[]),
  draw: vi.fn(),
}))
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  requestPermissionsAsync: phone.permission,
  scheduleNotificationAsync: phone.schedule,
  setNotificationChannelAsync: phone.channel,
  setNotificationHandler: () => undefined,
}))
vi.mock('expo-background-task', () => ({
  registerTaskAsync: phone.register,
  unregisterTaskAsync: phone.unregister,
  BackgroundTaskResult: { Success: 1, Failed: 2 },
}))
vi.mock('expo-task-manager', () => ({ defineTask: () => undefined, isTaskRegisteredAsync: phone.registered }))
vi.mock('react-native-android-widget', () => ({
  getWidgetInfo: phone.widgets,
  requestWidgetUpdate: phone.draw,
  registerWidgetTaskHandler: () => undefined,
  FlexWidget: 'FlexWidget',
  OverlapWidget: 'OverlapWidget',
  SvgWidget: 'SvgWidget',
  TextWidget: 'TextWidget',
}))

const token = (mint: string, symbol: string | null, buyers: number) => ({
  mint,
  symbol,
  name: symbol,
  image: null,
  price: 1.5,
  change24h: 2.4,
  buyers,
  trend: null,
})
const heat = (over: Partial<Heat> = {}): Heat => ({
  source: 'community',
  cells: [],
  hot: [token('A', 'JUP', 6), token('B', 'BONK', 3)],
  people: 9,
  area: 'near',
  updatedAt: 1,
  ...over,
})
const QUIET = heat({ hot: [], people: null })
const at = (hour: number) => new Date(2026, 11, 14, hour, 30)
const NOON = at(12)
const ROOM = { id: 'R', name: 'Hall B', endsAt: NOON.getTime() / 1000 + 3600 } as Room

beforeEach(() => {
  vi.clearAllMocks()
  phone.permission.mockResolvedValue({ granted: true })
  phone.widgets.mockImplementation(async (name: string) => (name === 'HotNearYou' ? [{ height: 180 }] : []))
  fake.heat.mockResolvedValue(heat())
  useApp.setState({ alerts: 'on', told: [], area: { source: 'shared', cell: 'CELL' }, room: null })
})

describe('what the widget shows', () => {
  it('shows the hottest tokens around the user', async () => {
    const glance = await loadGlance(fake, 'CELL', 5)
    expect(glance).toMatchObject({ title: copy.heat.title, note: null, at: 5 })
    expect(glance.rows.map((r) => [r.symbol, r.buyers])).toEqual([
      ['JUP', 6],
      ['BONK', 3],
    ])
    expect(fake.heat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ scope: 'near', cell: 'CELL' }))
  })

  it('says so when they are not from nearby', async () => {
    fake.heat.mockResolvedValueOnce(QUIET).mockResolvedValueOnce(heat({ source: 'seeker-sample', area: 'all' }))
    expect(await loadGlance(fake, 'CELL', 5)).toMatchObject({ title: copy.widget.owners, note: copy.widget.sample })
  })

  it('falls back to what trends on Solana, without any number of buyers', async () => {
    fake.heat.mockResolvedValue(QUIET)
    const pool = { ...token('C', 'WIF', 0), pool: 'P', liquidity: 1 }
    fake.trending.mockResolvedValue({ pools: [pool, pool, { ...pool, mint: 'D', symbol: null }], updatedAt: 1 })
    const { title, rows } = await loadGlance(fake, undefined, 5)
    expect([title, rows.map((r) => [r.symbol, r.buyers])]).toEqual([copy.heat.trending, [['WIF', null]]])
  })

  it('names CoinGecko, the time and the buyers, and leads to the token', async () => {
    const glance = await loadGlance(fake, 'CELL', NOON.getTime())
    const drawn = draw(WIDGET_NAME, glance, 300, 200)
    for (const words of ['Data: CoinGecko', '12:30', '6 buyers', 'BONK', 'thermal://token/A'])
      expect(drawn).toContain(words)
    expect(draw(WIDGET_NAME, null, 180, 110)).toContain(copy.widget.name)
  })

  it('says whose number the large one is, and lights one place for each', async () => {
    fake.heat.mockResolvedValueOnce(QUIET)
    fake.heat.mockResolvedValueOnce(heat({ source: 'seeker-sample', area: 'all', sampleSize: 150 }))
    const glance = await loadGlance(fake, 'CELL', NOON.getTime())
    const drawn = draw(HOTTEST_WIDGET, glance, 160, 160)
    for (const words of ['JUP', 'of 150 Seeker owners bought it today', 'Data: CoinGecko', 'thermal://token/A'])
      expect(drawn).toContain(words)
    expect(drawn.match(/fill-opacity=..0\.95/g)).toHaveLength(6)
    const { places } = placesFor(160, 160, 150)
    expect(litPlaces(places, 9, 160, 160).size).toBe(9)
  })

  it('draws every widget before the first answer, at any size', () => {
    for (const name of [HOTTEST_WIDGET, WIDGET_NAME, COINS_WIDGET])
      for (const [w, h] of [
        [110, 110],
        [180, 110],
        [420, 260],
      ] as const)
        expect(draw(name, null, w, h)).not.toMatch(/NaN|undefined/)
  })

  it('asks the server nothing when there is no widget', async () => {
    phone.widgets.mockResolvedValue([])
    await refreshWidgets()
    expect(fake.heat).not.toHaveBeenCalled()
    phone.widgets.mockImplementation(async (name: string) => (name === 'HotNearYou' ? [{ height: 180 }] : []))
    await refreshWidgets()
    expect(phone.draw).toHaveBeenCalledOnce()
  })
})

describe('the thermal picture', () => {
  const SIZES = [
    [180, 110],
    [266, 232],
    [330, 110],
    [330, 170],
    [420, 260],
  ] as const

  it('keeps the hexagons apart and inside the widget at every size', () => {
    for (const [w, h] of SIZES) {
      for (const heats of [[0.9, 0.65, 0.53], [0.9, 0.9, 0.9], [0.9, 0.2, 0.16], [0.3]]) {
        const blooms = placeBlooms(w, h, heats)
        expect(blooms.length, `${w}x${h}`).toBeGreaterThan(0)
        for (const [i, a] of blooms.entries()) {
          expect(a.x - a.r * 0.87).toBeGreaterThanOrEqual(0)
          expect(a.x + a.r * 0.87).toBeLessThanOrEqual(w)
          expect(a.y - a.r).toBeGreaterThanOrEqual(headerOf(h) - 7)
          expect(a.y + a.r).toBeLessThanOrEqual(h)
          for (const b of blooms.slice(i + 1))
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan((a.r + b.r) * 0.95)
        }
      }
    }
  })

  it('draws more buyers as a larger hexagon', () => {
    const [first, second, third] = placeBlooms(330, 170, [0.9, 0.6, 0.3])
    expect(first!.r).toBeGreaterThan(second!.r)
    expect(second!.r).toBeGreaterThan(third!.r)
  })

  it('is valid in both looks and small enough for a widget', () => {
    for (const look of ['light', 'dark'] as const) {
      const svg = drawField(420, 260, placeBlooms(420, 260, [0.9, 0.6, 0.3]), look)
      expect(svg).not.toMatch(/NaN|undefined|#[0-9a-f]*-/)
      expect(svg.length).toBeLessThan(80_000)
    }
    expect(drawField(180, 110, [], 'dark')).toMatch(/^<svg .*<\/svg>$/)
  })
})

const draw = (name: string, glance: Glance | null, width: number, height: number) =>
  JSON.stringify(expand(glanceWidget(name, { glance, height, width }).dark))

/** Calls the parts the way Android's builder does. */
function expand(node: any): unknown {
  if (Array.isArray(node)) return node.map(expand)
  if (!node || typeof node !== 'object') return node
  if (typeof node.type === 'function') return expand(node.type(node.props))
  return { type: node.type, ...node.props, children: expand(node.props.children) }
}

describe('when an alert is worth it', () => {
  it('names the hottest token the user has not heard about', () => {
    const now = NOON.getTime()
    expect(findSpike(heat(), [], now, null)).toEqual({
      mint: 'A',
      title: copy.alerts.nearTitle,
      body: copy.alerts.body(6, 'JUP'),
    })
    expect(findSpike(heat(), [{ mint: 'A', at: now - 3600_000 }], now, null)?.mint).toBe('B')
    expect(findSpike(heat(), [{ mint: 'A', at: now - 13 * 3600_000 }], now, null)?.mint).toBe('A')
    expect(findSpike(heat({ area: 'region' }), [], now, null)?.title).toBe(copy.alerts.regionTitle)
    expect(findSpike(heat(), [], now, 'Hall B')?.title).toBe('Hot in Hall B 🔥')
  })

  it('is silent when it is quiet, unnamed, or only a sample of strangers', () => {
    expect(findSpike(QUIET, [], 0, null)).toBeNull()
    expect(findSpike(heat({ hot: [token('A', null, 9)] }), [], 0, null)).toBeNull()
    expect(findSpike(heat({ source: 'seeker-sample' }), [], 0, null)).toBeNull()
  })

  it('keeps quiet at night and after three a day', () => {
    expect([22, 23, 0, 7].every((h) => isQuietHour(at(h)))).toBe(true)
    expect([8, 12, 21].some((h) => isQuietHour(at(h)))).toBe(false)
    const told = [1, 5, 20].map((h) => ({ mint: `${h}`, at: NOON.getTime() - h * 3600_000 }))
    expect(mayTell(told, NOON)).toBe(false)
    expect(mayTell(told.slice(1), NOON)).toBe(true)
  })
})

describe('looking around in the background', () => {
  it('tells once, and remembers it', async () => {
    expect(await lookForSpike(NOON)).toBe(true)
    expect(fake.heat).toHaveBeenCalledWith(expect.objectContaining({ scope: 'near', window: '1h', cell: 'CELL' }))
    expect(phone.schedule).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ content: expect.objectContaining({ data: { url: '/token/A' } }) }),
    )
    expect(useApp.getState().told).toEqual([{ mint: 'A', at: NOON.getTime() }])
  })

  it('looks in the room first', async () => {
    useApp.setState({ room: ROOM })
    await lookForSpike(NOON)
    expect(fake.heat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ scope: 'room', room: 'R' }))
    // And not in one that has ended.
    vi.clearAllMocks()
    useApp.setState({ room: { ...ROOM, endsAt: 1 }, told: [] })
    await lookForSpike(NOON)
    expect(fake.heat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ scope: 'near' }))
  })

  it('does not even ask the server when alerts are off, at night, or without an area', async () => {
    useApp.setState({ alerts: 'off' })
    await lookForSpike(NOON)
    useApp.setState({ alerts: 'on' })
    await lookForSpike(at(3))
    // A city someone only looks at is not where they are.
    useApp.setState({ area: { source: 'city', cell: 'CELL', name: 'Goa' } })
    await lookForSpike(NOON)
    expect(fake.heat).not.toHaveBeenCalled()
    expect(phone.schedule).not.toHaveBeenCalled()
  })

  it('survives a server that does not answer', async () => {
    fake.heat.mockRejectedValue(new Error('offline'))
    expect(await lookForSpike(NOON)).toBe(false)
    await refreshWidgets()
    expect(phone.draw).not.toHaveBeenCalled()
  })

  it('starts only with permission, shows how an alert looks, and stops', async () => {
    phone.permission.mockResolvedValueOnce({ granted: false })
    expect(await turnOnAlerts(copy.alerts.hello)).toBe(false)
    expect(phone.register).not.toHaveBeenCalled()
    expect(await turnOnAlerts(copy.alerts.hello)).toBe(true)
    expect(phone.register).toHaveBeenCalledOnce()
    expect(phone.schedule).toHaveBeenCalledOnce()
    await turnOffAlerts()
    expect(phone.unregister).toHaveBeenCalledOnce()
  })
})

describe('looking after own coins', () => {
  const own = [
    {
      mint: 'A',
      symbol: 'JUP',
      valueUsd: 50,
      crowd: { source: 'seeker-sample', size: 150, boughtToday: null, soldToday: 4 },
    },
  ]

  it('tells when people are leaving one, and looks once an hour', async () => {
    useApp.setState({ session: { address: 'W', tier: 'wallet' }, coinsAt: 0 })
    fake.coins.mockResolvedValue(own)
    expect(await lookForLeaving(NOON)).toBe(true)
    expect(phone.schedule).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        content: expect.objectContaining({ title: 'People are leaving JUP', data: { url: '/token/A' } }),
      }),
    )
    expect(await lookForLeaving(new Date(NOON.getTime() + 30 * 60_000))).toBe(false)
    expect(fake.coins).toHaveBeenCalledOnce()
    // An hour later it looks again, but has already said it.
    expect(await lookForLeaving(new Date(NOON.getTime() + 61 * 60_000))).toBe(false)
    expect(fake.coins).toHaveBeenCalledTimes(2)
  })

  it('asks nothing at night, without a wallet, or with alerts off', async () => {
    useApp.setState({ session: null, coinsAt: 0 })
    await lookForLeaving(NOON)
    useApp.setState({ session: { address: 'W', tier: 'wallet' } })
    await lookForLeaving(at(2))
    useApp.setState({ alerts: 'off' })
    await lookForLeaving(NOON)
    expect(fake.coins).not.toHaveBeenCalled()
  })
})
