import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { AppState } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BuyScreen from '@/app/buy/[mint]'
import { ApiError } from '@/src/api/errors'
import type { Balances, ExecuteResult, Order, OrderRequest, TokenBundle } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { useApp } from '@/src/state/app-store'
import { WalletError } from '@/src/wallet/types'
import { ME, MINT, order, sign, SIGNATURE } from './fixtures'

vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-haptics', () => ({
  impactAsync: async () => undefined,
  selectionAsync: async () => undefined,
  notificationAsync: async () => undefined,
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 's', Error: 'e', Warning: 'w' },
}))

const nav = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), dismissTo: vi.fn(), canGoBack: () => true },
  usePreventRemove: vi.fn(),
}))
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => nav.params,
  useRouter: () => nav.router,
  useIsFocused: () => true,
  usePreventRemove: nav.usePreventRemove,
}))

const fake = vi.hoisted(() => ({
  token: vi.fn(),
  balances: vi.fn(),
  order: vi.fn(),
  execute: vi.fn(),
  sent: vi.fn(),
  signTransaction: vi.fn(),
  signAndSendTransaction: vi.fn(),
}))
vi.mock('@/src/services', async () => {
  const { createBuyer } = await import('./buy')
  const { useApp: app } = await import('@/src/state/app-store')
  const api = {
    token: fake.token,
    balances: fake.balances,
    swap: { order: fake.order, execute: fake.execute, sent: fake.sent },
  }
  return {
    api,
    buyer: createBuyer({
      wallet: { signTransaction: fake.signTransaction, signAndSendTransaction: fake.signAndSendTransaction },
      api,
      waitForForeground: async () => true,
      unsure: { get: () => app.getState().unsureBuy, set: (buy) => app.getState().setUnsureBuy(buy) },
    }),
  }
})

const BUNDLE: TokenBundle = {
  token: { mint: MINT, symbol: 'JTO', name: 'Jito', image: null, decimals: 9, price: 2, change24h: 1 },
  chart: null,
  local: { buyers: null, trend: null, area: 'all' },
  safety: {
    verdict: 'healthy',
    checks: [{ id: 'honeypot', level: 'ok', text: 'You can sell it' }],
    someUnavailable: false,
  },
  pool: null,
  updatedAt: 1_800_000_000,
  stale: false,
}
const BALANCES: Balances = {
  sol: { amount: '0.42', usd: 80 },
  usdc: { amount: '12', usd: 12 },
  skr: { amount: '0', usd: 0 },
}
const SUCCESS: ExecuteResult = { status: 'success', signature: SIGNATURE, outAmount: '1234.567', problem: null }

let client: QueryClient
let count = 0
/** Changes the next orders. */
let over: Partial<Order>

async function open() {
  const screen = await render(
    <QueryClientProvider client={client}>
      <BuyScreen />
    </QueryClientProvider>,
  )
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const hold = async (name: string, ms = 800) => {
    await fireEvent(screen.getByRole('button', { name }), 'pressIn')
    await wait(ms)
  }
  await wait(500)
  return { screen, wait, hold }
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 })
  vi.clearAllMocks()
  AppState.currentState = 'active'
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  nav.params = { mint: MINT }
  over = {}
  useApp.setState({ session: { address: ME, tier: 'wallet' }, unsureBuy: null })
  fake.token.mockResolvedValue(BUNDLE)
  fake.balances.mockResolvedValue(BALANCES)
  fake.order.mockImplementation(async ({ usd }: OrderRequest) => {
    count++
    const base = order()
    return {
      ...base,
      requestId: `r-${count}`,
      in: { ...base.in, usd },
      out: { mint: MINT, amount: `${count}.5` },
      ...over,
    }
  })
  fake.signTransaction.mockImplementation(async (_address: string, transaction: Uint8Array) => sign(transaction))
  fake.execute.mockResolvedValue(SUCCESS)
})
afterEach(async () => {
  await cleanup()
  client.clear()
  vi.useRealTimers()
})

describe('buying', () => {
  it('shows the quote, buys exactly that order, and refreshes the map, balances and my coins', async () => {
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { screen, hold } = await open()
    expect(screen.getByText(`≈ ${count}.5 JTO`)).toBeTruthy()
    expect(screen.getByText(copy.buy.route)).toBeTruthy()
    expect(screen.getByText(copy.buy.source)).toBeTruthy()
    expect(screen.getByText(copy.buy.feesTiny)).toBeTruthy()

    await hold('Hold to buy $10')
    expect(fake.execute).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ requestId: `r-${count}` }))
    expect(screen.getByText('Done. You received 1,234.56 JTO.')).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.buy.solscan })).toBeTruthy()
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey?.[0])).toEqual(['heat', 'balances', 'coins', 'token'])
    await fireEvent.press(screen.getByRole('button', { name: copy.token.backToMap }))
    expect(nav.router.dismissTo).toHaveBeenCalledWith('/map')
  })

  it('refreshes the price every 15 seconds, but not while holding or signing', async () => {
    const { screen, wait, hold } = await open()
    const first = count
    await wait(15_000)
    expect(count).toBe(first + 1)

    let finish: (signed: Uint8Array) => void = () => undefined
    fake.signTransaction.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    await wait(14_900)
    const seen = count
    await hold('Hold to buy $10', 800)
    expect(count).toBe(seen)
    await wait(30_000)
    expect(count).toBe(seen)
    expect(screen.getByRole('button', { name: copy.buy.waitingForWallet, busy: true })).toBeTruthy()
    expect(nav.usePreventRemove).toHaveBeenLastCalledWith(true)
    await act(async () => finish(sign(new Uint8Array(Buffer.from(order().transaction!, 'base64')))))
    expect(fake.execute).toHaveBeenCalledWith(expect.objectContaining({ requestId: `r-${seen}` }))
  })

  it('keeps the quote still when a newer one arrives during the hold', async () => {
    const { screen, wait } = await open()
    let answer: (o: Order) => void = () => undefined
    fake.order.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await wait(15_000)
    const seen = `r-${count}`
    const button = screen.getByRole('button', { name: 'Hold to buy $10' })
    await fireEvent(button, 'pressIn')
    await act(async () => answer(order({ requestId: 'newer', out: { mint: MINT, amount: '999' } })))
    expect(screen.queryByText('≈ 999 JTO')).toBeNull()
    await wait(800)
    expect(fake.execute).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ requestId: seen }))
  })

  it('is calm when the user says no, and gets a fresh order', async () => {
    const { screen, wait, hold } = await open()
    fake.signTransaction.mockRejectedValueOnce(new WalletError('cancelled'))
    const before = count
    await hold('Hold to buy $10')
    await wait(0)
    expect(screen.getByRole('alert', { name: 'No worries, nothing was sent.' })).toBeTruthy()
    expect(fake.execute).not.toHaveBeenCalled()
    expect(count).toBe(before + 1)
    await hold('Hold to buy $10')
    expect(fake.execute).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ requestId: `r-${before + 1}` }))
  })

  it('shows a failed buy as failed', async () => {
    fake.execute.mockResolvedValue({
      status: 'failed',
      signature: null,
      outAmount: null,
      problem: { code: 'PRICE_MOVED', message: 'The price changed. Nothing was bought.' },
    })
    const { screen, wait, hold } = await open()
    await hold('Hold to buy $10')
    expect(screen.getByText(copy.buy.failedTitle)).toBeTruthy()
    expect(screen.getByText('The price changed. Nothing was bought.')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: copy.buy.retry }))
    await wait(0)
    expect(screen.queryByText(copy.buy.failedTitle)).toBeNull()
    // With a fresh order, right away.
    expect(screen.getByRole('button', { name: 'Hold to buy $10' })).toBeTruthy()
  })
})

describe('when the result is not known', () => {
  it('says so, links to the transaction, and only allows a new buy after 2 minutes and a check', async () => {
    fake.execute.mockResolvedValue({ status: 'unknown', signature: SIGNATURE, outAmount: null, problem: null })
    const { screen, wait, hold } = await open()
    await hold('Hold to buy $10')
    expect(screen.getByText(copy.buy.unsureTitle)).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.buy.solscanCheck })).toBeTruthy()
    expect(screen.queryByText(/^Done/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Hold to buy/ })).toBeNull()
    await wait(115_000)
    expect(screen.queryByRole('button', { name: copy.buy.unsureDone })).toBeNull()
    await wait(6_000)
    await fireEvent.press(screen.getByRole('button', { name: copy.buy.unsureDone }))
    await wait(500)
    expect(screen.getByRole('button', { name: 'Hold to buy $10' })).toBeTruthy()
  })

  it('still says so after the app was closed, for any token', async () => {
    const at = Date.now() - 1000
    useApp.setState({ unsureBuy: { address: ME, mint: ME, symbol: 'BONK', usd: 25, signature: null, at } })
    const { screen } = await open()
    expect(screen.getByText(copy.buy.unsure('$25', 'BONK'))).toBeTruthy()
    expect(screen.getByText(copy.buy.unsureWallet)).toBeTruthy()
    expect(screen.queryByRole('button', { name: copy.buy.solscanCheck })).toBeNull()
    expect(fake.order).not.toHaveBeenCalled()
  })
})

describe('before buying', () => {
  it("shows the server's problem in place of the button", async () => {
    over = { transaction: null, problem: { code: 'X', message: 'You need about 0.004 SOL more for this buy.' } }
    const { screen, wait } = await open()
    expect(screen.getByRole('alert', { name: 'You need about 0.004 SOL more for this buy.' })).toBeTruthy()
    expect(screen.getByText(`≈ ${count}.5 JTO`)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /buy \$/i })).toBeNull()
    // Waits for the user, because only they can fix it.
    const before = count
    await wait(120_000)
    expect(count).toBe(before)
    over = {}
    await fireEvent.press(screen.getByRole('button', { name: copy.common.tryAgain }))
    await wait(0)
    expect(screen.getByRole('button', { name: 'Hold to buy $10' })).toBeTruthy()
  })

  it('takes the price away when a refresh fails', async () => {
    const { screen, wait } = await open()
    fake.order.mockRejectedValue(new ApiError('NO_ROUTE', { status: 422 }))
    await wait(15_000)
    expect(screen.getByRole('alert', { name: copy.errors.noRoute })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Hold to buy $10' })).toBeNull()
  })

  it.each<[string, () => void, string]>([
    [
      'red flags',
      () => fake.token.mockResolvedValue({ ...BUNDLE, safety: { ...BUNDLE.safety, verdict: 'red' } }),
      copy.buy.redFlags,
    ],
    ['no safety card', () => fake.token.mockRejectedValue(new ApiError('SERVICE_UNAVAILABLE')), copy.buy.unchecked],
    [
      'a safety card without checks',
      () =>
        fake.token.mockResolvedValue({ ...BUNDLE, safety: { verdict: 'careful', checks: [], someUnavailable: true } }),
      copy.buy.unchecked,
    ],
    ['a big price impact', () => void (over = { priceImpactPct: -12 }), copy.buy.highImpact('12%')],
  ])('needs a 2 second hold with %s', async (_case, arrange, reason) => {
    arrange()
    const { screen, wait, hold } = await open()
    await wait(1500)
    expect(screen.getByText(copy.buy.holdAnyway(reason))).toBeTruthy()
    await hold('Buy anyway · $10', 1900)
    expect(fake.signTransaction).not.toHaveBeenCalled()
    await wait(100)
    expect(fake.signTransaction).toHaveBeenCalledOnce()
  })

  it('hides SKR without a balance, and the token itself', async () => {
    const { screen } = await open()
    expect(screen.getByRole('button', { name: 'SOL 0.42', selected: true })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'USDC 12' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /SKR/ })).toBeNull()
  })

  it('offers SKR with a balance', async () => {
    fake.balances.mockResolvedValue({ ...BALANCES, skr: { amount: '50', usd: null } })
    const { screen, wait } = await open()
    await fireEvent.press(screen.getByRole('button', { name: 'SKR 50' }))
    await wait(500)
    expect(fake.order).toHaveBeenLastCalledWith({ payWith: 'SKR', outputMint: MINT, usd: 10 })
  })

  it('checks a typed amount, and asks for a price once typing stops', async () => {
    const { screen, wait } = await open()
    await fireEvent.press(screen.getByRole('button', { name: copy.buy.custom }))
    const input = screen.getByLabelText(copy.buy.customLabel)
    await fireEvent.changeText(input, '101')
    await wait(500)
    expect(screen.getByRole('alert', { name: 'The largest buy is $100.' })).toBeTruthy()
    fake.order.mockClear()
    for (const text of ['1', '12', '12.5']) await fireEvent.changeText(input, text)
    expect(screen.queryByRole('button', { name: /Hold to buy/ })).toBeNull()
    await wait(500)
    await wait(0)
    expect(fake.order).toHaveBeenCalledExactlyOnceWith({ payWith: 'SOL', outputMint: MINT, usd: 12.5 })
    expect(screen.getByRole('button', { name: 'Hold to buy $12.50' })).toBeTruthy()
  })

  it('sends people without a session to connect, and asks for no price', async () => {
    useApp.setState({ session: null })
    const { screen } = await open()
    await fireEvent.press(screen.getByRole('button', { name: copy.connect.button }))
    expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/connect', params: { buy: MINT } })
    expect(fake.order).not.toHaveBeenCalled()
  })

  it('refuses a link that is not a token', async () => {
    nav.params = { mint: '../settings' }
    const { screen } = await open()
    expect(screen.getByText(copy.token.notFoundTitle)).toBeTruthy()
    expect(fake.token).not.toHaveBeenCalled()
  })
})
