import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Heat, Room } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { useApp } from '@/src/state/app-store'
import { lookForSpike, refreshWidget, turnOffAlerts, turnOnAlerts } from './background'
import { loadGlance } from './glance'
import { findSpike, isQuietHour, mayTell } from './spike'
import { GlanceWidget } from './widget'

const fake = vi.hoisted(() => ({ heat: vi.fn(), trending: vi.fn() }))
vi.mock('@/src/services', () => ({ api: fake }))
const phone = vi.hoisted(() => ({
  schedule: vi.fn(async (_: unknown) => 'id'),
  channel: vi.fn(async () => null),
  permission: vi.fn(async () => ({ granted: true })),
  register: vi.fn(async () => undefined),
  unregister: vi.fn(async () => undefined),
  registered: vi.fn(async () => true),
  widgets: vi.fn(async () => [{ height: 180 }] as unknown[]),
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
  phone.widgets.mockResolvedValue([{ height: 180 }])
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

  it('draws as many rows as fit, names CoinGecko and leads to the token', async () => {
    const glance = await loadGlance(fake, 'CELL', NOON.getTime())
    const drawn = (height: number) => JSON.stringify(expand(GlanceWidget({ glance, height })))
    expect(drawn(180)).toContain('BONK')
    expect(drawn(110)).not.toContain('BONK')
    expect(drawn(180)).toContain('Data: CoinGecko')
    expect(drawn(180)).toContain('thermal://token/A')
    expect(JSON.stringify(expand(GlanceWidget({ glance: null, height: 110 })))).toContain(copy.widget.empty)
  })

  it('asks the server nothing when there is no widget', async () => {
    phone.widgets.mockResolvedValue([])
    await refreshWidget()
    expect(fake.heat).not.toHaveBeenCalled()
    phone.widgets.mockResolvedValue([{ height: 180 }])
    await refreshWidget()
    expect(phone.draw).toHaveBeenCalledOnce()
  })
})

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
    await refreshWidget()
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
