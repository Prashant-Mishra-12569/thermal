import { readdirSync, readFileSync } from 'node:fs'
import { fireEvent, render } from '@testing-library/react-native'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  Banner,
  Button,
  Chip,
  EmptyState,
  linePath,
  Pill,
  PriceChart,
  SafetyCard,
  SkeletonRows,
  TokenRow,
} from '@/src/components'
import type { SafetyCheck } from '@/src/api/schemas'
import type { SafetyCardProps } from '@/src/components/safety-card'
import { copy } from '@/src/copy/strings'

// Native image view, not available in tests.
vi.mock('expo-image', () => ({ Image: () => null }))

const haptics = vi.hoisted(() => ({ selectionAsync: vi.fn(async () => undefined) }))
vi.mock('expo-haptics', () => haptics)

type Element = { props: Record<string, unknown> }

/** At least 48 dp, and free to grow with large text. */
function expectTouchTarget(element: Element) {
  const { height, minHeight, minWidth } = StyleSheet.flatten(element.props.style as StyleProp<ViewStyle>) ?? {}
  expect(minHeight).toBeGreaterThanOrEqual(48)
  expect(minWidth).toBeGreaterThanOrEqual(48)
  expect(height).toBeUndefined()
}

beforeEach(() => {
  haptics.selectionAsync.mockClear()
})

describe('Button', () => {
  it('can be pressed, and is big enough to hit', async () => {
    const onPress = vi.fn()
    const screen = await render(<Button label="Continue" onPress={onPress} />)
    const button = screen.getByRole('button', { name: 'Continue' })
    expectTouchTarget(button)
    await fireEvent.press(button)
    expect(onPress).toHaveBeenCalledOnce()
  })

  it('says why it is waiting and ignores taps', async () => {
    const onPress = vi.fn()
    const screen = await render(
      <Button label="Connect wallet" loading loadingLabel={copy.signIn.waitingForWallet} onPress={onPress} />,
    )
    const button = screen.getByRole('button', { name: copy.signIn.waitingForWallet, busy: true, disabled: true })
    await fireEvent.press(button)
    expect(onPress).not.toHaveBeenCalled()
  })

  it('ignores taps when disabled', async () => {
    const onPress = vi.fn()
    const screen = await render(<Button disabled label="Buy" onPress={onPress} variant="danger" />)
    await fireEvent.press(screen.getByRole('button', { name: 'Buy', disabled: true }))
    expect(onPress).not.toHaveBeenCalled()
  })
})

describe('Chip', () => {
  it('reports its choice, with a full-size touch area and a light tick', async () => {
    const onPress = vi.fn()
    const screen = await render(<Chip accessibilityLabel="Last 24 hours" label="24h" onPress={onPress} selected />)
    const chip = screen.getByRole('button', { name: 'Last 24 hours', selected: true })
    expectTouchTarget(chip)
    await fireEvent.press(chip)
    expect(onPress).toHaveBeenCalledOnce()
    expect(haptics.selectionAsync).toHaveBeenCalledOnce()
  })

  it('still works on a phone without haptics', async () => {
    haptics.selectionAsync.mockRejectedValueOnce(new Error('no motor'))
    const onPress = vi.fn()
    const screen = await render(<Chip label="1h" onPress={onPress} />)
    await fireEvent.press(screen.getByRole('button', { name: '1h' }))
    expect(onPress).toHaveBeenCalledOnce()
  })
})

describe('Pill', () => {
  it.each([
    ['healthy', '✓', 'Looks healthy'],
    ['careful', '!', 'Be careful'],
    ['red', '✕', 'Red flags'],
  ] as const)('%s shows an icon and words', async (verdict, icon, words) => {
    const screen = await render(<Pill verdict={verdict} />)
    expect(screen.getByText(icon, { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByText(words)).toBeTruthy()
    expect(screen.getByLabelText(`Safety check: ${words}`)).toBeTruthy()
  })
})

describe('SafetyCard', () => {
  const check = (id: string, level: SafetyCheck['level'], text: string, value = 'No') =>
    ({ id, level, text, label: `${id}?`, value, why: level === 'ok' ? null : `${id} matters` }) as const
  const checks = [
    check('honeypot', 'ok', 'You can sell it', '$9.97 back'),
    check('mint_authority', 'warn', 'The creator can still print more'),
    check('freeze_authority', 'risk', 'Your tokens could be frozen'),
    check('liquidity', 'ok', '$900k available to trade', '$900k'),
  ]
  const card = (over: Partial<SafetyCardProps> = {}) =>
    render(<SafetyCard checks={checks} label="JTO" someUnavailable={false} verdict="red" {...over} />)

  it('says the verdict, the reasons with the serious one first, and the facts that are fine', async () => {
    const screen = await card()
    expect(screen.getByRole('header', { name: copy.safety.verdict.red })).toBeTruthy()
    expect(screen.getByText('One serious problem with JTO.')).toBeTruthy()
    const problems = screen.getAllByLabelText(/^(Careful|Red flag): /).map((e) => e.props.accessibilityLabel)
    expect(problems).toEqual([
      'Red flag: Your tokens could be frozen. freeze_authority matters',
      'Careful: The creator can still print more. mint_authority matters',
    ])
    expect(screen.getByText('$9.97 back')).toBeTruthy()
    expect(screen.getByText(copy.safety.footer)).toBeTruthy()
  })

  it('describes the hexagon in words: the worst answer on each side, and what was not checked', async () => {
    const screen = await card()
    expect(
      screen.getByLabelText(
        'Selling: fine, Rules: red flag, Owners: not checked, Trading: not checked, Age: not checked, Money: fine',
      ),
    ).toBeTruthy()
  })

  it('says how much there is to know', async () => {
    const warn = (id: string) => check(id, 'warn', id)
    const cases: [Partial<SafetyCardProps>, string][] = [
      [{ verdict: 'healthy', checks: [checks[0]!] }, copy.safety.summary.clear],
      [{ verdict: 'careful', checks: [checks[0]!] }, copy.safety.summary.incomplete],
      [{ verdict: 'healthy', checks: [warn('pool_age')] }, 'One thing to know before you buy JTO.'],
      [{ verdict: 'careful', checks: [warn('pool_age'), warn('liquidity')] }, 'Two things to know before you buy JTO.'],
      [{ verdict: 'careful', checks: [] }, copy.safety.noChecks],
    ]
    for (const [over, text] of cases) expect((await card(over)).getByText(text)).toBeTruthy()
  })

  it('works with an older server and with checks it does not know', async () => {
    const screen = await card({
      checks: [
        { id: 'honeypot', level: 'ok', text: 'You can sell it' },
        { id: 'brand_new', level: 'risk', text: 'Something new' },
      ],
      someUnavailable: true,
    })
    expect(screen.getByText('You can sell it')).toBeTruthy()
    expect(screen.getByLabelText('Red flag: Something new')).toBeTruthy()
    expect(screen.getByText(new RegExp(`^${copy.safety.someUnavailable}`))).toBeTruthy()
  })
})

describe('PriceChart', () => {
  it('places points by time and price', () => {
    const points = [
      { t: 0, p: 1 },
      { t: 75, p: 3 },
      { t: 100, p: 2 },
    ]
    expect(linePath(points)).toBe('M2.0 94.0 L239.0 2.0 L318.0 48.0')
    expect(linePath(points.map(({ t }) => ({ t, p: 5 })))).toBe('M2.0 48.0 L239.0 48.0 L318.0 48.0')
  })

  it('says the low and the high, and draws nothing without enough points', async () => {
    const screen = await render(
      <PriceChart
        points={[
          { t: 1, p: 0.8 },
          { t: 2, p: 0.95 },
        ]}
      />,
    )
    expect(screen.getByText('Last 24 hours: low $0.80, high $0.95')).toBeTruthy()
    for (const points of [null, [], [{ t: 1, p: 1 }]]) {
      expect((await render(<PriceChart points={points} />)).toJSON()).toBeNull()
    }
  })
})

describe('TokenRow', () => {
  it('opens with one tap and is read as one thing, without the parts we do not have', async () => {
    const onPress = vi.fn()
    const token = { mint: 'M'.repeat(44), symbol: 'JUP', name: 'Jupiter', image: null, price: null, change24h: 4.2 }
    const screen = await render(<TokenRow {...token} detail="11 buyers" onPress={onPress} />)
    await fireEvent.press(screen.getByRole('button', { name: 'JUP, Jupiter, 11 buyers, +4.2% in 24 hours' }))
    expect(onPress).toHaveBeenCalledOnce()
  })
})

describe('SkeletonRows', () => {
  it('is announced once as loading', async () => {
    const screen = await render(<SkeletonRows count={4} />)
    const list = screen.getByRole('progressbar', { name: 'Loading', busy: true })
    expect(list.children).toHaveLength(4)
  })
})

describe('EmptyState', () => {
  it('shows a heading, words and a way forward', async () => {
    const invite = vi.fn()
    const { title, body, invite: label } = copy.heat.empty
    const screen = await render(
      <EmptyState body={body} title={title}>
        <Button label={label} onPress={invite} />
      </EmptyState>,
    )
    expect(screen.getByRole('header', { name: title })).toBeTruthy()
    expect(screen.getByText(body)).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: label }))
    expect(invite).toHaveBeenCalledOnce()
  })
})

describe('Banner', () => {
  it('is an alert with an action you can hit', async () => {
    const onPress = vi.fn()
    const message = copy.states.offline('4 min ago')
    const screen = await render(<Banner action={{ label: 'Try again', onPress }} message={message} />)
    expect(screen.getByRole('alert', { name: message }).props.accessibilityLiveRegion).toBe('polite')
    const action = screen.getByRole('button', { name: 'Try again' })
    expectTouchTarget(action)
    await fireEvent.press(action)
    expect(onPress).toHaveBeenCalledOnce()
  })
})

it('components take every colour from the tokens', () => {
  const folder = `${process.cwd()}/src/components`
  const files = readdirSync(folder, { recursive: true }).map(String)
  for (const file of files.filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.'))) {
    const source = readFileSync(`${folder}/${file}`, 'utf8')
    expect(source, file).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|['"](?:white|black|red)['"]/i)
  }
})
