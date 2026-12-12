import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, cleanup, render } from '@testing-library/react-native'
import { Text } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { useSaved } from '@/src/saved/store'
import { useApp } from './app-store'
import { useAppReady } from './use-app-ready'

const Ready = () => <Text>{useAppReady() ? 'ready' : 'waiting'}</Text>

afterEach(async () => {
  await cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('waits for the settings and the last map, but never longer than a second', async () => {
  vi.useFakeTimers()
  let finish: (file: string | null) => void = () => undefined
  vi.spyOn(AsyncStorage, 'getItem').mockImplementation((key) =>
    key === 'thermal.saved' ? new Promise((resolve) => (finish = resolve)) : Promise.resolve(null),
  )
  void useSaved.persist.rehydrate()
  await act(async () => void (await useApp.persist.rehydrate()))
  const screen = await render(<Ready />)
  expect(screen.getByText('waiting')).toBeTruthy()
  await act(async () => finish(null))
  expect(screen.getByText('ready')).toBeTruthy()
  await cleanup()

  void useSaved.persist.rehydrate()
  const slow = await render(<Ready />)
  expect(slow.getByText('waiting')).toBeTruthy()
  await act(async () => void (await vi.advanceTimersByTimeAsync(1000)))
  expect(slow.getByText('ready')).toBeTruthy()
})
