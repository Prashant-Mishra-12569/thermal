import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Connect from '@/app/connect'
import { copy } from '@/src/copy/strings'
import { MINT } from './fixtures'

vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-haptics', () => ({}))
const nav = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  router: { back: vi.fn(), replace: vi.fn(), dismissTo: vi.fn(), canGoBack: () => true },
}))
vi.mock('expo-router', () => ({ useLocalSearchParams: () => nav.params, useRouter: () => nav.router }))
vi.mock('@/src/services', () => ({ api: { me: { get: async () => ({ ghost: false }) } }, tokens: {}, wallet: {} }))
vi.mock('@/src/wallet', () => ({
  waitForForeground: async () => true,
  signIn: async () => ({ status: 'signed-in', address: 'A', tier: 'wallet', flairs: { skr: false } }),
}))

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Connect />
    </QueryClientProvider>,
  )

beforeEach(() => void vi.clearAllMocks())
afterEach(cleanup)

it('brings people back to the token they were about to buy', async () => {
  nav.params = { buy: MINT }
  const screen = await open()
  await fireEvent.press(screen.getByRole('button', { name: copy.connect.notNow }))
  expect(nav.router.back).toHaveBeenCalledOnce()
  await fireEvent.press(screen.getByRole('button', { name: copy.connect.button }))
  expect(nav.router.dismissTo).toHaveBeenCalledExactlyOnceWith({ pathname: '/buy/[mint]', params: { mint: MINT } })
  expect(nav.router.replace).not.toHaveBeenCalled()
})

it('goes to the welcome screen otherwise, also when the link is odd', async () => {
  nav.params = { buy: 'https://evil.example' }
  const screen = await open()
  await fireEvent.press(screen.getByRole('button', { name: copy.connect.button }))
  expect(nav.router.replace).toHaveBeenCalledExactlyOnceWith('/welcome')
})
