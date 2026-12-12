import { onlineManager } from '@tanstack/react-query'
import { AppState } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { watchConnection } from './watch-connection'

type State = { isConnected: boolean | null; isInternetReachable?: boolean }
const net = vi.hoisted(() => ({
  listener: (_: unknown) => undefined as void,
  addEventListener: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@react-native-community/netinfo', () => ({ default: net }))

let cameBack: (state: string) => void
const report = (state: State) => net.listener(state)

beforeEach(() => {
  vi.useFakeTimers()
  net.addEventListener.mockImplementation((listener) => {
    net.listener = listener
    return () => undefined
  })
  vi.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    cameBack = listener as never
    return { remove: () => undefined }
  })
  watchConnection()
})
afterEach(() => {
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('is offline only after a short gap has lasted', () => {
  report({ isConnected: false })
  vi.advanceTimersByTime(1000)
  expect(onlineManager.isOnline()).toBe(true)
  report({ isConnected: true })
  vi.advanceTimersByTime(5000)
  expect(onlineManager.isOnline()).toBe(true)
  report({ isConnected: false })
  vi.advanceTimersByTime(1600)
  expect(onlineManager.isOnline()).toBe(false)
  report({ isConnected: true })
  expect(onlineManager.isOnline()).toBe(true)
})

it('does not trust "no internet" or "unknown"', () => {
  report({ isConnected: null })
  report({ isConnected: true, isInternetReachable: false })
  vi.advanceTimersByTime(5000)
  expect(onlineManager.isOnline()).toBe(true)
})

it('asks again when the app comes back, because Android may not say the network is open', async () => {
  report({ isConnected: false })
  vi.advanceTimersByTime(1600)
  expect(onlineManager.isOnline()).toBe(false)
  net.refresh.mockResolvedValue({ isConnected: true })
  cameBack('active')
  await vi.advanceTimersByTimeAsync(0)
  expect(net.refresh).toHaveBeenCalledOnce()
  expect(onlineManager.isOnline()).toBe(true)
})
