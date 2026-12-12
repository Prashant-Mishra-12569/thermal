import { AppState, type AppStateStatus } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { waitForForeground } from './foreground'

let emit: (state: AppStateStatus) => void
const remove = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  remove.mockClear()
  vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    emit = listener as typeof emit
    return { remove }
  })
})

afterEach(() => {
  AppState.currentState = 'active'
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('waitForForeground', () => {
  it('continues at once when the app is in front', async () => {
    AppState.currentState = 'active'
    expect(await waitForForeground()).toBe(true)
  })

  it('waits for the user to come back', async () => {
    AppState.currentState = 'background'
    const waiting = waitForForeground()
    emit('inactive')
    expect(remove).not.toHaveBeenCalled()
    emit('active')
    expect(await waiting).toBe(true)
    expect(remove).toHaveBeenCalledOnce()
  })

  it('gives up in the end', async () => {
    AppState.currentState = 'background'
    const waiting = waitForForeground(5000)
    await vi.advanceTimersByTimeAsync(5000)
    expect(await waiting).toBe(false)
    expect(remove).toHaveBeenCalledOnce()
  })
})
