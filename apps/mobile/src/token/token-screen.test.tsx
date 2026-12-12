import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { Linking } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TokenScreen from '@/app/token/[mint]'
import { ApiError } from '@/src/api/errors'
import type { TokenBundle } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { useSaved } from '@/src/saved/store'
import { useApp } from '@/src/state/app-store'

vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-haptics', () => ({}))
const nav = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), dismissTo: vi.fn(), canGoBack: vi.fn(() => true) },
}))
vi.mock('expo-router', () => ({ useLocalSearchParams: () => nav.params, useRouter: () => nav.router }))
const fake = vi.hoisted(() => ({ token: vi.fn() }))
vi.mock('@/src/services', () => ({ api: fake }))

const MINT = 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL'
const NOW = 1_800_000_000
const POOL = 'https://www.geckoterminal.com/solana/pools/P?utm_source=thermal&utm_medium=referral'
const BUNDLE: TokenBundle = {
  token: { mint: MINT, symbol: 'JTO', name: 'Jito', image: null, decimals: 9, price: 0.8421, change24h: 4.2 },
  chart: [
    { t: NOW - 7200, p: 0.8 },
    { t: NOW - 3600, p: 0.95 },
  ],
  local: { buyers: 11, trend: 'Heating up', area: 'near' },
  safety: {
    verdict: 'careful',
    checks: [{ id: 'honeypot', level: 'ok', text: 'You can sell it' }],
    someUnavailable: true,
  },
  pool: { address: 'P', dex: 'Orca', url: POOL },
  updatedAt: NOW - 240,
  stale: false,
}

let client: QueryClient
async function open() {
  const screen = await render(
    <QueryClientProvider client={client}>
      <TokenScreen />
    </QueryClientProvider>,
  )
  await act(async () => void (await vi.advanceTimersByTimeAsync(3000)))
  return screen
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW * 1000 })
  vi.clearAllMocks()
  client = new QueryClient()
  nav.params = { mint: MINT }
  useApp.setState({ session: null, window: '24h', scope: 'near', area: { source: 'shared', cell: 'CELL' } })
  useSaved.setState({ heat: [], tokens: [], trending: null })
  fake.token.mockResolvedValue(BUNDLE)
})
afterEach(async () => {
  await cleanup()
  onlineManager.setOnline(true)
  client.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('token sheet', () => {
  it('shows what we know, for the area on the map', async () => {
    const openUrl = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never)
    const screen = await open()
    expect(fake.token).toHaveBeenCalledWith(MINT, { cell: 'CELL', window: '24h' })
    for (const words of [
      'JTO',
      'Jito',
      '$0.8421',
      '+4.2% in 24 hours',
      '11 buyers near you · Heating up',
      'You can sell it',
      `${copy.safety.someUnavailable}. ${copy.safety.footer}`,
      'Last 24 hours: low $0.80, high $0.95',
    ]) {
      expect(screen.getByText(words), words).toBeTruthy()
    }
    // Next to the name, and as the headline of the safety section.
    expect(screen.getAllByText('Be careful')).toHaveLength(2)
    await fireEvent.press(screen.getByRole('link', { name: copy.token.pool }))
    expect(openUrl).toHaveBeenCalledWith(POOL)
  })

  it('leaves out what is missing, and links only to GeckoTerminal', async () => {
    fake.token.mockResolvedValue({
      ...BUNDLE,
      token: { ...BUNDLE.token, symbol: null, name: null, price: null, change24h: null },
      chart: null,
      local: { buyers: null, trend: null, area: 'near' },
      pool: { address: 'P', dex: null, url: 'https://evil.example/geckoterminal.com' },
    })
    const screen = await open()
    expect(screen.getByRole('header', { name: 'jtoj…9mCL' })).toBeTruthy()
    expect(screen.getByText(copy.token.noPrice)).toBeTruthy()
    for (const words of [/buyers/, /Last 24 hours/, /null|undefined|NaN/]) expect(screen.queryByText(words)).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('says when the data is old', async () => {
    fake.token.mockResolvedValue({ ...BUNDLE, stale: true })
    const screen = await open()
    expect(screen.getByRole('alert', { name: copy.states.marketSlow('4 min ago') })).toBeTruthy()
  })

  it('offers to try again after an error', async () => {
    fake.token.mockRejectedValue(new ApiError('NETWORK'))
    const screen = await open()
    expect(screen.getByRole('alert', { name: copy.errors.unreachable })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Buy/ })).toBeNull()
    fake.token.mockResolvedValue(BUNDLE)
    await fireEvent.press(screen.getByRole('button', { name: copy.common.tryAgain }))
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)))
    expect(screen.getByRole('button', { name: 'Buy JTO' })).toBeTruthy()
  })

  it('knows a wrong link from a token nobody knows, and asks only once', async () => {
    fake.token.mockRejectedValue(new ApiError('TOKEN_NOT_FOUND', { status: 404 }))
    expect((await open()).getByText(copy.token.notFoundTitle)).toBeTruthy()
    expect(fake.token).toHaveBeenCalledOnce()
    fake.token.mockClear()
    nav.params = { mint: 'javascript:alert(1)' }
    expect((await open()).getByText(copy.token.notFoundTitle)).toBeTruthy()
    expect(fake.token).not.toHaveBeenCalled()
  })

  it('buys when signed in, and connects first when not', async () => {
    const screen = await open()
    await fireEvent.press(screen.getByRole('button', { name: 'Buy JTO' }))
    expect(nav.router.push).toHaveBeenLastCalledWith({ pathname: '/connect', params: { buy: MINT } })
    await act(async () => useApp.setState({ session: { address: 'A', tier: 'wallet' } }))
    await fireEvent.press(screen.getByRole('button', { name: 'Buy JTO' }))
    expect(nav.router.push).toHaveBeenLastCalledWith({ pathname: '/buy/[mint]', params: { mint: MINT } })
  })

  it('shows the saved copy at once, but never lets anyone buy on it', async () => {
    useSaved.getState().keepToken({ ...BUNDLE, updatedAt: NOW - 7200 })
    let answer: (bundle: TokenBundle) => void = () => undefined
    fake.token.mockReturnValue(new Promise<TokenBundle>((resolve) => (answer = resolve)))
    const screen = await open()
    expect(screen.getByText('$0.8421')).toBeTruthy()
    expect(screen.getByText(copy.common.updated('2 hours ago'))).toBeTruthy()
    // Counted for another area or time, so it is not shown as if it were now.
    expect(screen.queryByText(/buyers/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Buy JTO', disabled: true })).toBeTruthy()
    await act(async () => answer(BUNDLE))
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)))
    expect(screen.getByRole('button', { name: 'Buy JTO', disabled: false })).toBeTruthy()
    expect(screen.queryByText(/^Updated/)).toBeNull()
  })

  it('opens offline when it was seen before, and says so when it was not', async () => {
    onlineManager.setOnline(false)
    const empty = await open()
    expect(empty.getByText(copy.states.offlineBody)).toBeTruthy()
    await cleanup()
    useSaved.getState().keepToken(BUNDLE)
    const screen = await open()
    expect(screen.getByLabelText(copy.states.offline('4 min ago'))).toBeTruthy()
    expect(screen.getByText('You can sell it')).toBeTruthy()
    expect(fake.token).not.toHaveBeenCalled()
  })

  it('goes to the start when it was opened from a link', async () => {
    nav.router.canGoBack.mockReturnValueOnce(false)
    const screen = await open()
    nav.router.canGoBack.mockReturnValueOnce(false)
    await fireEvent.press(screen.getByRole('button', { name: copy.token.back }))
    expect(nav.router.replace).toHaveBeenCalledWith('/')
  })
})
