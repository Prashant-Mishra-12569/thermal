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
  const checks = [
    { id: 'honeypot', level: 'ok', text: 'You can sell it (not a honeypot)' },
    { id: 'mint_authority', level: 'warn', text: 'The creator can still print more' },
    { id: 'freeze_authority', level: 'risk', text: 'Your tokens could be frozen' },
  ] as const

  it('shows every check as an icon and words, and says it is not advice', async () => {
    const screen = await render(<SafetyCard checks={[...checks]} someUnavailable={false} />)
    for (const icon of ['✓', '!', '✕']) expect(screen.getByText(icon, { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByLabelText('Good: You can sell it (not a honeypot)')).toBeTruthy()
    expect(screen.getByLabelText('Careful: The creator can still print more')).toBeTruthy()
    expect(screen.getByLabelText('Red flag: Your tokens could be frozen')).toBeTruthy()
    expect(screen.getByText(copy.safety.footer)).toBeTruthy()
    expect(screen.queryByText(copy.safety.someUnavailable)).toBeNull()
  })

  it('shows plain information without calling it good or bad', async () => {
    const info = { id: 'new', level: 'info', text: 'Includes exchange wallets' } as const
    const screen = await render(<SafetyCard checks={[info]} someUnavailable={false} />)
    expect(screen.getByLabelText('Includes exchange wallets')).toBeTruthy()
    expect(screen.getByText('i', { includeHiddenElements: true })).toBeTruthy()
  })

  it('says when some checks are missing', async () => {
    const screen = await render(<SafetyCard checks={[...checks]} someUnavailable />)
    expect(screen.getByText(copy.safety.someUnavailable)).toBeTruthy()
  })

  it('never looks fine when nothing could be checked', async () => {
    const screen = await render(<SafetyCard checks={[]} someUnavailable />)
    expect(screen.getByText(copy.safety.noChecks)).toBeTruthy()
    expect(screen.queryByText('✓', { includeHiddenElements: true })).toBeNull()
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
  for (const file of readdirSync(folder).filter((name) => !name.includes('.test.'))) {
    const source = readFileSync(`${folder}/${file}`, 'utf8')
    expect(source, file).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|['"](?:white|black|red)['"]/i)
  }
})
