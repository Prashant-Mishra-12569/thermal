import { act, fireEvent, render } from '@testing-library/react-native'
import { AccessibilityInfo } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copy } from '@/src/copy/strings'
import { HoldButton } from './hold-button'

const haptics = vi.hoisted(() => ({ impactAsync: vi.fn(async () => undefined) }))
vi.mock('expo-haptics', () => ({ ...haptics, ImpactFeedbackStyle: { Light: 'light' } }))

const LABEL = 'Hold to buy $10'

async function setup(warning: string | null = null) {
  const onComplete = vi.fn()
  const onHoldChange = vi.fn()
  const screen = await render(
    <HoldButton
      confirm={{ question: 'Buy JUP for $10?', yes: 'Yes, buy for $10' }}
      label={LABEL}
      onComplete={onComplete}
      onHoldChange={onHoldChange}
      warning={warning}
    />,
  )
  const button = () => screen.getByRole('button', { name: LABEL })
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  return { screen, button, wait, onComplete, onHoldChange }
}

beforeEach(() => {
  vi.useFakeTimers()
  haptics.impactAsync.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('HoldButton', () => {
  it('finishes after 800 ms, with three light ticks on the way', async () => {
    const { button, wait, onComplete, onHoldChange } = await setup()
    await fireEvent(button(), 'pressIn')
    expect(onHoldChange).toHaveBeenLastCalledWith(true)
    await wait(799)
    expect(onComplete).not.toHaveBeenCalled()
    expect(haptics.impactAsync).toHaveBeenCalledTimes(3)
    await wait(1)
    expect(onComplete).toHaveBeenCalledOnce()
    expect(onHoldChange).toHaveBeenLastCalledWith(false)
    // Lifting the finger afterwards does nothing.
    await fireEvent(button(), 'pressOut')
    await wait(5000)
    expect(onComplete).toHaveBeenCalledOnce()
    expect(onHoldChange).toHaveBeenCalledTimes(2)
  })

  it('cancels when released early, and starts from zero next time', async () => {
    const { button, wait, onComplete, onHoldChange } = await setup()
    await fireEvent(button(), 'pressIn')
    await wait(700)
    await fireEvent(button(), 'pressOut')
    expect(onHoldChange).toHaveBeenLastCalledWith(false)
    await wait(5000)
    await fireEvent(button(), 'pressIn')
    await wait(700)
    expect(onComplete).not.toHaveBeenCalled()
    await wait(100)
    expect(onComplete).toHaveBeenCalledOnce()
  })

  it('takes 2 seconds and says why when there is a warning', async () => {
    const { screen, button, wait, onComplete } = await setup(copy.buy.redFlags)
    expect(screen.getByText('This token has red flags. Hold for 2 seconds to buy anyway.')).toBeTruthy()
    await fireEvent(button(), 'pressIn')
    await wait(1999)
    expect(onComplete).not.toHaveBeenCalled()
    await wait(1)
    expect(onComplete).toHaveBeenCalledOnce()
  })

  it('does not finish after it left the screen', async () => {
    const { screen, button, wait, onComplete, onHoldChange } = await setup()
    await fireEvent(button(), 'pressIn')
    await screen.unmount()
    expect(onHoldChange).toHaveBeenLastCalledWith(false)
    await wait(5000)
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('still works on a phone without a vibration motor', async () => {
    haptics.impactAsync.mockRejectedValue(new Error('no motor'))
    const { button, wait, onComplete } = await setup()
    await fireEvent(button(), 'pressIn')
    await wait(800)
    expect(onComplete).toHaveBeenCalledOnce()
  })
})

describe('with a screen reader', () => {
  beforeEach(() => {
    vi.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true)
  })

  it('is a normal button that asks first', async () => {
    const { screen, button, wait, onComplete, onHoldChange } = await setup(copy.buy.redFlags)
    await wait(0)
    // Nothing to hold here, so it does not say so.
    expect(screen.getByText(copy.buy.redFlags)).toBeTruthy()
    await fireEvent.press(button())
    expect(onComplete).not.toHaveBeenCalled()
    expect(onHoldChange).toHaveBeenLastCalledWith(true)
    expect(screen.getByText('Buy JUP for $10?').props.accessibilityLiveRegion).toBe('assertive')
    await fireEvent.press(screen.getByRole('button', { name: 'Yes, buy for $10' }))
    expect(onComplete).toHaveBeenCalledOnce()
    expect(onHoldChange).toHaveBeenLastCalledWith(false)
  })

  it('can be dismissed', async () => {
    const { screen, button, wait, onComplete, onHoldChange } = await setup()
    await wait(0)
    await fireEvent.press(button())
    await fireEvent.press(screen.getByRole('button', { name: copy.buy.confirmNo }))
    expect(onHoldChange).toHaveBeenLastCalledWith(false)
    expect(button()).toBeTruthy()
    expect(onComplete).not.toHaveBeenCalled()
  })
})
