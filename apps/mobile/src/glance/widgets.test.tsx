import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { AppState } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Widgets from '@/app/widgets'
import { copy } from '@/src/copy/strings'

const phone = vi.hoisted(() => ({ pin: vi.fn(), info: vi.fn(), back: (_: string) => {} }))
vi.mock('react-native-android-widget', () => ({
  getWidgetInfo: phone.info,
  requestPinWidget: phone.pin,
  WidgetPreview: () => null,
  FlexWidget: 'FlexWidget',
  OverlapWidget: 'OverlapWidget',
  SvgWidget: 'SvgWidget',
  TextWidget: 'TextWidget',
}))
vi.mock('./background', () => ({ glanceNow: async () => null }))
vi.mock('expo-router', () => ({ useRouter: () => ({ back: vi.fn() }) }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-haptics', () => ({}))

const { widgets } = copy
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 10)))
const open = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const screen = await render(
    <QueryClientProvider client={client}>
      <Widgets />
    </QueryClientProvider>,
  )
  await settle()
  return screen
}

beforeEach(() => {
  vi.clearAllMocks()
  phone.info.mockResolvedValue([])
  phone.pin.mockResolvedValue(true)
  vi.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    phone.back = listener as (state: string) => void
    return { remove: () => undefined } as never
  })
})
afterEach(cleanup)

it('adds only the one that was chosen, however often it is tapped', async () => {
  const screen = await open()
  const buttons = screen.getAllByRole('button', { name: widgets.add })
  expect(buttons).toHaveLength(3)
  await fireEvent.press(buttons[1]!)
  await fireEvent.press(buttons[1]!)
  await fireEvent.press(buttons[2]!)
  expect(phone.pin).toHaveBeenCalledExactlyOnceWith({ widgetName: 'HotNearYou' })

  // Back from the question the phone asked.
  phone.info.mockImplementation(async (name: string) => (name === 'HotNearYou' ? [{}] : []))
  await act(async () => phone.back('active'))
  await settle()
  expect(screen.getAllByText(widgets.added)).toHaveLength(1)
  expect(screen.getAllByRole('button', { name: widgets.add })).toHaveLength(2)
  await fireEvent.press(screen.getAllByRole('button', { name: widgets.add })[0]!)
  expect(phone.pin).toHaveBeenLastCalledWith({ widgetName: 'HottestCoin' })
})

it('explains how to do it by hand when the home screen does not let an app ask', async () => {
  phone.pin.mockResolvedValue(false)
  const screen = await open()
  await fireEvent.press(screen.getAllByRole('button', { name: widgets.add })[0]!)
  expect(screen.getByText(widgets.byHand)).toBeTruthy()
})
