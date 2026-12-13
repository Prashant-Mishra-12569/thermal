import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import { Share } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Ask from '@/app/ask'
import Coins from '@/app/coins'
import { ApiError } from '@/src/api/errors'
import type { Answer, AskedCoin, Crowd, OwnCoin } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { COUNT, drawFlow, planFlow } from '@/src/glance/flow'
import { flowOf, loadCoinsGlance } from '@/src/glance/glance'
import { findLeaving } from '@/src/glance/spike'
import { useApp } from '@/src/state/app-store'
import { CrowdCard } from './crowd-card'
import { crowdAnswer, crowdLine, moodOf, ownPriceLine, paidLine } from './words'

vi.mock('expo-haptics', () => ({}))
vi.mock('expo-image', () => ({ Image: () => null }))
const nav = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: vi.fn(() => true) },
}))
vi.mock('expo-router', () => ({ useLocalSearchParams: () => nav.params, useRouter: () => nav.router }))
const fake = vi.hoisted(() => ({ ask: vi.fn(), coins: vi.fn(), moves: vi.fn() }))
vi.mock('@/src/services', () => ({ api: fake }))
const clipboard = vi.hoisted(() => ({ getString: vi.fn() }))
vi.mock('@react-native-clipboard/clipboard', () => ({ default: clipboard }))

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const SKR = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'
const COPY = '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr'
const NONE = { buyers: null, holding: null, boughtToday: null, soldToday: null, paid: null }
const crowd = (over: Partial<Crowd> = {}): Crowd => ({ source: 'seeker-sample', size: 150, ...NONE, ...over })
const asked = (mint: string, symbol: string, over: Partial<AskedCoin> = {}): AskedCoin => ({
  mint,
  symbol,
  name: symbol,
  image: null,
  price: 1,
  change24h: 1,
  crowd: crowd(),
  sameName: 1,
  listed: null,
  ...over,
})
const answer = (coins: AskedCoin[], over: Partial<Answer> = {}): Answer => ({
  coins,
  byName: false,
  readPost: false,
  ...over,
})
const coin = (symbol: string, valueUsd: number, over: Partial<OwnCoin> = {}): OwnCoin => ({
  mint: `mint-${symbol}`,
  symbol,
  name: symbol,
  image: null,
  price: 1,
  change24h: 1,
  amount: 1,
  valueUsd,
  paid: null,
  crowd: crowd(),
  ...over,
})
const LEAVING = crowd({ buyers: 10, holding: 4, boughtToday: null, soldToday: 5 })

let client: QueryClient
const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 15)))
async function open(screen: ReactElement) {
  const view = await render(<QueryClientProvider client={client}>{screen}</QueryClientProvider>)
  await tick()
  return view
}

beforeEach(() => {
  vi.clearAllMocks()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  nav.params = {}
  useApp.setState({ session: { address: 'A', tier: 'wallet' }, alerts: 'on', told: [] })
  fake.moves.mockResolvedValue({ source: 'seeker-sample', size: 150, arriving: [], leaving: [], updatedAt: 1 })
})
afterEach(async () => {
  await cleanup()
  client.clear()
  vi.restoreAllMocks()
})

describe('the words', () => {
  it('says how many bought it, and who kept it', () => {
    expect(crowdAnswer(crowd({ buyers: 35, holding: 34 }), 'SKR')).toEqual({
      headline: '35 of 150 Seeker owners bought SKR this week.',
      still: '34 still have it.',
    })
    expect(crowdAnswer(crowd({ buyers: 5, holding: 5 }), 'X').still).toBe(copy.crowd.still.all)
    expect(crowdAnswer(crowd({ buyers: 5, holding: 'few' }), 'X').still).toBe(copy.crowd.still.few)
    expect(crowdAnswer(crowd({ buyers: 5 }), 'X').still).toBeNull()
    expect(crowdAnswer(crowd({ source: 'community', size: 9, buyers: 4 }), 'X').headline).toBe(
      '4 people on Thermal bought X this week.',
    )
  })

  it('never turns "fewer than 3" into a number', () => {
    const { headline, still } = crowdAnswer(crowd(), 'SCAM')
    expect(headline).toBe('Hardly any of 150 Seeker owners bought SCAM this week.')
    expect(still).toBeNull()
    expect(crowdLine(crowd())).toBe(copy.crowd.nobody)
    expect(crowdLine(null)).toBe(copy.crowd.quiet)
  })

  it('knows where people are going', () => {
    expect(moodOf(LEAVING)).toBe('leaving')
    expect(moodOf(crowd({ boughtToday: 9, soldToday: 3 }))).toBe('arriving')
    expect(moodOf(crowd({ boughtToday: 3, soldToday: 3 }))).toBe('steady')
    expect(crowdLine(LEAVING)).toBe('5 sold today')
    expect(crowdLine(crowd({ buyers: 8, holding: 6 }))).toBe('6 of 8 still have it')
  })

  it('compares prices without false precision', () => {
    expect(paidLine(1, 1.01)).toContain('close to the price now')
    expect(paidLine(1, 1.5)).toContain('up 50%')
    expect(paidLine(2, 1)).toContain('down 50%')
    expect([paidLine(null, 1), paidLine(1, null), paidLine(0, 1)]).toEqual([null, null, null])
    expect(ownPriceLine(0.8, 1)).toBe('You paid 20% less than they did')
    expect(ownPriceLine(1.3, 1)).toBe('You paid 30% more than they did')
    expect(ownPriceLine(1.005, 1)).toBe(copy.coins.you.same)
    expect(ownPriceLine(null, 1)).toBeNull()
  })
})

it('the answer can be shared, with a link that shows it to anyone', async () => {
  const share = vi.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined })
  const view = await render(
    <CrowdCard
      crowd={crowd({ buyers: 35, holding: 34, boughtToday: 9, paid: 0.01 })}
      label="SKR"
      mint={SKR}
      price={0.02}
    />,
  )
  expect(view.getByText('9 bought today')).toBeTruthy()
  await fireEvent.press(view.getByRole('button', { name: copy.crowd.share }))
  expect(share.mock.calls[0]![0]).toEqual({
    message: `35 of 150 Seeker owners bought SKR this week. 34 still have it. Asked on Thermal: https://getthermal.pages.dev/?coin=${SKR}`,
  })
})

describe('asking', () => {
  it('goes straight to the answer, and sends only the clues', async () => {
    nav.params = { text: `Hi mum, my pin is 4471. Look: https://pump.fun/coin/${BONK}` }
    fake.ask.mockResolvedValue(answer([asked(BONK, 'BONK')]))
    await open(<Ask />)
    expect(fake.ask).toHaveBeenCalledExactlyOnceWith(BONK)
    expect(nav.router.replace).toHaveBeenCalledWith({ pathname: '/token/[mint]', params: { mint: BONK } })
  })

  it('never opens a coin by itself when others use its name', async () => {
    nav.params = { text: '$SKR is flying' }
    fake.ask.mockResolvedValue(
      answer(
        [
          asked(SKR, 'SKR', { sameName: 2, listed: true, crowd: crowd({ buyers: 35, holding: 34 }) }),
          asked(COPY, 'SKR', { sameName: 2, listed: false }),
        ],
        { byName: true },
      ),
    )
    const view = await open(<Ask />)
    expect(nav.router.replace).not.toHaveBeenCalled()
    expect(view.getByText('2 coins are called SKR.')).toBeTruthy()
    expect(view.getByText(new RegExp(copy.ask.best))).toBeTruthy()
    expect(view.getByText(new RegExp(copy.ask.copy))).toBeTruthy()
    await fireEvent.press(view.getByText(new RegExp(copy.ask.best)))
    expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/token/[mint]', params: { mint: SKR } })
  })

  it('says so when there is no coin in it, without asking anyone', async () => {
    nav.params = { text: 'see you at 8' }
    const view = await open(<Ask />)
    expect(fake.ask).not.toHaveBeenCalled()
    expect(view.getByText(copy.ask.nothing.title)).toBeTruthy()
  })

  it('explains a post that names no coin', async () => {
    nav.params = { text: 'https://x.com/a/status/1' }
    fake.ask.mockResolvedValue(answer([], { readPost: true }))
    expect((await open(<Ask />)).getByText(copy.ask.nothing.post)).toBeTruthy()
  })

  it('takes a typed name, and a pasted link', async () => {
    fake.ask.mockResolvedValue(answer([asked(BONK, 'BONK')]))
    const view = await open(<Ask />)
    await fireEvent.changeText(view.getByLabelText(copy.ask.placeholder), 'bonk')
    await fireEvent.press(view.getByRole('button', { name: copy.ask.ask }))
    await tick()
    expect(fake.ask).toHaveBeenLastCalledWith('$BONK')
    await cleanup()

    clipboard.getString.mockResolvedValue(`https://jup.ag/tokens/${SKR}`)
    const again = await open(<Ask />)
    await fireEvent.press(again.getByRole('button', { name: copy.ask.paste }))
    await tick()
    expect(fake.ask).toHaveBeenLastCalledWith(SKR)
  })

  it('offers another try when the server does not answer', async () => {
    nav.params = { text: BONK }
    fake.ask.mockRejectedValue(new ApiError('NETWORK'))
    const view = await open(<Ask />)
    expect(view.getByText(copy.errors.unreachable)).toBeTruthy()
    expect(view.queryByText(copy.ask.nothing.title)).toBeNull()
  })
})

describe('my coins', () => {
  it('puts the coins people are leaving on top, and compares the price', async () => {
    fake.coins.mockResolvedValue([
      coin('BIG', 500, { crowd: crowd({ buyers: 8, holding: 6, paid: 1 }), paid: 0.5 }),
      coin('HOT', 20, { crowd: LEAVING }),
    ])
    const view = await open(<Coins />)
    const names = view
      .getAllByRole('button')
      .map((b) => b.props.accessibilityLabel as string)
      .filter((l) => /^(BIG|HOT)/.test(l ?? ''))
    expect(names[0]).toContain('HOT. $20.00 in your wallet. People are leaving. 5 sold today')
    expect(names[1]).toContain('You paid 50% less than they did')
  })

  it('has something to show without a wallet, and with an empty one', async () => {
    const move = { ...asked(SKR, 'SKR'), ...crowd({ boughtToday: 9 }) }
    fake.moves.mockResolvedValue({ source: 'seeker-sample', size: 150, arriving: [move], leaving: [], updatedAt: 1 })
    useApp.setState({ session: null })
    const view = await open(<Coins />)
    expect(fake.coins).not.toHaveBeenCalled()
    expect(view.getByText(copy.coins.signIn.title)).toBeTruthy()
    expect(view.getByText('9 bought, fewer than 3 sold')).toBeTruthy()
    await cleanup()
    useApp.setState({ session: { address: 'A', tier: 'explorer' } })
    fake.coins.mockResolvedValue([])
    expect((await open(<Coins />)).getByText(copy.coins.empty)).toBeTruthy()
  })
})

describe('the alert that people are leaving', () => {
  const now = Date.now()
  it('is about the most valuable such coin, once in twelve hours', () => {
    const coins = [coin('A', 10, { crowd: LEAVING }), coin('B', 90, { crowd: LEAVING }), coin('C', 900)]
    const first = findLeaving(coins, [], now)!
    expect([first.mint, first.title, first.body]).toEqual([
      'mint-B',
      'People are leaving B',
      '5 of 150 Seeker owners sold today. You still have it.',
    ])
    expect(findLeaving(coins, [{ mint: first.key, at: now - 3600_000 }], now)?.mint).toBe('mint-A')
    // An alert about people buying it is something else.
    expect(findLeaving(coins, [{ mint: 'mint-B', at: now }], now)?.mint).toBe('mint-B')
  })

  it('is silent about dust, and while more people come than go', () => {
    expect(findLeaving([coin('A', 2, { crowd: LEAVING })], [], now)).toBeNull()
    expect(
      findLeaving(
        [coin('A', 50, { crowd: crowd({ boughtToday: 9, soldToday: 5 }) }), coin('B', 50, { crowd: null })],
        [],
        now,
      ),
    ).toBeNull()
  })
})

describe('the widget of my coins', () => {
  it('shows the most valuable coins, and always the one people leave', async () => {
    const api = {
      moves: vi.fn(),
      coins: async () => [
        coin('BIG', 400),
        coin('MID', 100),
        coin('C', 90),
        coin('D', 80),
        coin('OUT', 4, { crowd: LEAVING }),
      ],
    }
    const { rows } = await loadCoinsGlance(api, true, 1)
    expect(rows.map((r) => r.symbol)).toEqual(['BIG', 'MID', 'OUT'])
    expect(rows[2]!.flow).toMatchObject({ left: 5, over: 'day' })
  })

  it('shows where the crowd goes to someone without coins, in both directions', async () => {
    const move = (symbol: string, over: Partial<Crowd>) => ({ ...asked(`m-${symbol}`, symbol), ...crowd(over) })
    const moves = async () => ({
      source: 'seeker-sample' as const,
      size: 150,
      arriving: [
        move('SKR', { boughtToday: 9, soldToday: 4 }),
        move('JUP', { boughtToday: 3 }),
        move('X', { boughtToday: 3 }),
      ],
      leaving: [move('ZEC', { soldToday: 3 })],
      updatedAt: 1,
    })
    const coins = vi.fn(async () => [])
    for (const signedIn of [false, true]) {
      const { title, rows } = await loadCoinsGlance({ coins, moves }, signedIn, 1)
      expect(title).toBe(copy.widget.moves)
      expect(rows.map((r) => [r.symbol, r.flow?.came, r.flow?.left])).toEqual([
        ['SKR', 9, 4],
        ['ZEC', null, 3],
        ['JUP', 3, null],
      ])
    }
    // Nobody signed in: nobody's coins are asked for.
    expect(coins).toHaveBeenCalledOnce()
  })

  it('says who still has it on a quiet day, and nothing when there are too few', () => {
    expect(flowOf(crowd({ buyers: 39, holding: 31 }))).toEqual({ came: 31, left: 8, over: 'week' })
    expect(flowOf(crowd({ buyers: null, holding: null }))).toEqual({ came: null, left: null, over: 'day' })
    expect(flowOf(null)).toEqual({ came: null, left: null, over: 'day' })
  })

  it('draws one hexagon for each person, inside the widget and beside their number', () => {
    const flows = [
      { came: 9, left: 4, over: 'day' as const },
      { came: 3, left: null, over: 'day' as const },
    ]
    for (const [w, h] of [
      [250, 110],
      [266, 232],
      [330, 160],
      [420, 260],
    ] as const) {
      const plan = planFlow(w, h, flows)
      expect(drawFlow(w, h, plan, 'dark').match(/<polygon/g)).toHaveLength(9 + 4 + 3)
      for (const row of plan.rows) {
        expect(row.from).toBeLessThan(plan.axis)
        expect(row.to + COUNT).toBeLessThanOrEqual(w)
      }
    }
    // A crowd that does not fit is drawn smaller, never outside.
    const many = planFlow(330, 160, [{ came: 900, left: 300, over: 'day' }])
    expect(many.rows[0]!.to + COUNT).toBeLessThanOrEqual(330)
    expect(drawFlow(330, 160, planFlow(330, 160, []), 'light')).toMatch(/^<svg .*<\/svg>$/)
  })
})
