import { readdirSync, readFileSync } from 'node:fs'
import { fireEvent, render } from '@testing-library/react-native'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Banner, Button, Chip, EmptyState, Pill, SkeletonRows } from '@/src/components'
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
