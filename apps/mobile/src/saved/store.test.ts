import AsyncStorage from '@react-native-async-storage/async-storage'
import { latLngToCell } from 'h3-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Heat, TokenBundle } from '@/src/api/schemas'
import { useApp } from '@/src/state/app-store'
import { findHeat, MAX_AGE_MS, readSaved, useSaved, type SavedHeat } from './store'

const HOME = latLngToCell(19.076, 72.8777, 7)
const NEXT_DOOR = latLngToCell(19.1, 72.8777, 7)
const DELHI = latLngToCell(28.6139, 77.209, 7)
const NOW = 1_800_000_000_000
const HEAT: Heat = { cells: [], hot: [], people: 14, area: 'near', updatedAt: NOW / 1000 }
const entry = (over: Partial<SavedHeat> = {}): SavedHeat => ({
  at: NOW,
  scope: 'near',
  window: '24h',
  cell: HOME,
  zoom: 10,
  data: HEAT,
  ...over,
})
const bundle = (mint: string): TokenBundle => ({
  token: { mint, symbol: 'JUP', name: null, image: null, price: 1, change24h: 1, decimals: 6 },
  chart: null,
  local: { buyers: 11, trend: 'Heating up', area: 'near' },
  safety: { verdict: 'healthy', checks: [], someUnavailable: false },
  pool: null,
  updatedAt: NOW / 1000,
  stale: false,
})
const stored = () => AsyncStorage.getItem('thermal.saved')

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW })
  useSaved.setState({ heat: [], tokens: [], trending: null })
  await useSaved.persist.clearStorage()
  return () => void vi.useRealTimers()
})

describe('what is kept', () => {
  it('comes back after a restart', async () => {
    useSaved.getState().keepHeat(entry())
    useSaved.getState().keepToken(bundle('A'))
    const file = await stored()
    // A new start: nothing in memory, the file still there.
    useSaved.setState({ heat: [], tokens: [], trending: null })
    await AsyncStorage.setItem('thermal.saved', file!)
    await useSaved.persist.rehydrate()
    expect(useSaved.getState().heat).toEqual([entry()])
    expect(useSaved.getState().tokens[0]!.data.token.symbol).toBe('JUP')
  })

  it('is the newest of each, and only a handful', () => {
    const { keepHeat, keepToken } = useSaved.getState()
    keepHeat(entry())
    keepHeat(entry({ at: NOW + 1 }))
    expect(useSaved.getState().heat).toHaveLength(1)
    for (let zoom = 0; zoom < 20; zoom++) keepHeat(entry({ zoom }))
    for (let i = 0; i < 20; i++) keepToken(bundle(`T${i}`))
    keepToken(bundle('T12'))
    const { heat, tokens } = useSaved.getState()
    expect(heat).toHaveLength(6)
    expect(heat[0]!.zoom).toBe(19)
    expect(tokens).toHaveLength(12)
    expect(tokens[0]!.data.token.mint).toBe('T12')
  })

  it('leaves out the local count of a token, which belongs to a place and a time', async () => {
    useSaved.getState().keepToken(bundle('A'))
    expect(useSaved.getState().tokens[0]!.data.local).toEqual({ buyers: null, trend: null, area: 'all' })
    expect(await stored()).not.toContain('11')
  })

  it('does not last longer than a day, and survives a broken or older file', () => {
    const old = entry({ at: NOW - MAX_AGE_MS })
    const fromTheFuture = entry({ at: NOW + MAX_AGE_MS })
    expect(readSaved({ heat: [old, fromTheFuture, entry(), { at: NOW }, 'x', null] }, NOW).heat).toEqual([entry()])
    for (const junk of [null, undefined, 'x', [], { heat: 1, tokens: {}, trending: 'x' }]) {
      expect(readSaved(junk, NOW)).toEqual({ heat: [], tokens: [], trending: null })
    }
  })
})

describe('findHeat', () => {
  it('prefers the exact view, then another zoom or the hexagon next door', () => {
    const exact = entry({ zoom: 11 })
    const other = entry({ cell: NEXT_DOOR })
    const view = { scope: 'near', window: '24h', cell: HOME, zoom: 11 } as const
    expect(findHeat([other, exact], view)).toBe(exact)
    expect(findHeat([other], view)).toBe(other)
  })

  it('never passes off another place, time or group as this one', () => {
    const view = { scope: 'near', window: '24h', cell: HOME, zoom: 10 } as const
    expect(findHeat([entry({ cell: DELHI })], view)).toBeUndefined()
    expect(findHeat([entry({ window: '7d' })], view)).toBeUndefined()
    expect(findHeat([entry({ scope: 'all', cell: null })], view)).toBeUndefined()
  })
})

describe('signing out', () => {
  beforeEach(() => {
    useApp.setState({ session: { address: 'A', tier: 'seeker' }, area: { source: 'shared', cell: HOME }, skr: true })
    useSaved.getState().keepHeat(entry())
    useSaved.getState().keepToken(bundle('A'))
  })

  it.each([
    ['disconnect', () => useApp.getState().signedOut()],
    ['delete my data', () => useApp.getState().forgetEverything()],
    ['another wallet', () => useApp.getState().signedIn({ address: 'B', tier: 'wallet' })],
  ])('%s empties it, on the phone too', async (_name, leave) => {
    leave()
    expect(useSaved.getState()).toMatchObject({ heat: [], tokens: [], trending: null })
    expect(useApp.getState()).toMatchObject({ skr: false, areaRes: 7, ghost: false })
    expect(await stored()).toBeNull()
  })

  it('keeps it when the same wallet signs in again', () => {
    useApp.getState().signedIn({ address: 'A', tier: 'wallet' })
    expect(useSaved.getState().heat).toHaveLength(1)
  })

  it('ignores a late answer about someone who has left', () => {
    useApp.getState().signedOut()
    const me = { wallet: 'A', tier: 'seeker', flairs: { skr: true }, ghost: true, areaRes: 6, rooms: [] } as const
    useApp.getState().applyMe({ ...me, rooms: [] })
    expect(useApp.getState()).toMatchObject({ session: null, skr: false, ghost: false, areaRes: 7 })
  })
})
