import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '@/app/_layout'
import { copy } from '@/src/copy/strings'
import { useSaved } from '@/src/saved/store'

vi.mock('@expo-google-fonts/geist', () => ({}))
vi.mock('@expo-google-fonts/geist-mono', () => ({}))
vi.mock('@expo-google-fonts/instrument-serif', () => ({}))
vi.mock('expo-font', () => ({}))
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: async () => true }))
vi.mock('expo-status-bar', () => ({}))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-haptics', () => ({}))
vi.mock('expo-notifications', () => ({}))
vi.mock('@/src/glance/background', () => ({}))
vi.mock('@react-native-community/netinfo', () => ({ default: { addEventListener: () => () => undefined } }))
const nav = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('expo-router', () => ({ router: nav, Stack: () => null }))

afterEach(cleanup)

it('stays calm, hides the technical error, and starts over', async () => {
  const retry = vi.fn(async () => undefined)
  const forget = vi.spyOn(useSaved.getState(), 'forget')
  const screen = await render(<ErrorBoundary error={new Error('h3 exploded at 0x12')} retry={retry} />)
  expect(screen.getByRole('header', { name: copy.states.crashTitle })).toBeTruthy()
  expect(screen.queryByText(/h3 exploded/)).toBeNull()
  // Also when there is no screen to go back to yet.
  nav.replace.mockImplementation(() => {
    throw new Error('not mounted')
  })
  await fireEvent.press(screen.getByRole('button', { name: copy.common.tryAgain }))
  expect(forget).toHaveBeenCalledOnce()
  expect(nav.replace).toHaveBeenCalledWith('/')
  expect(retry).toHaveBeenCalledOnce()
})
