import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { StyleSheet, type ViewStyle } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Settings from '@/app/settings'
import { ApiError } from '@/src/api/errors'
import type { Me } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { useSaved } from '@/src/saved/store'
import { useApp } from '@/src/state/app-store'
import { clearAmbientCache } from '@/src/test/map'

vi.mock('@maplibre/maplibre-react-native', async () => (await import('@/src/test/map')).mapMock)
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-haptics', () => ({}))
vi.mock('react-native-android-widget', () => ({ requestPinWidget: fakeGlance.pin }))
const fakeGlance = vi.hoisted(() => ({
  on: vi.fn(),
  off: vi.fn(),
  pin: vi.fn(),
  refresh: vi.fn(async () => undefined),
}))
vi.mock('@/src/glance/background', () => ({
  turnOnAlerts: fakeGlance.on,
  turnOffAlerts: fakeGlance.off,
  refreshWidgets: fakeGlance.refresh,
}))
vi.mock('@/src/glance/widget', () => ({ WIDGET_NAME: 'W', COINS_WIDGET: 'C' }))
vi.mock('expo-constants', () => ({ default: {} }))
const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), dismissAll: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => nav }))
const fake = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), delete: vi.fn(), clear: vi.fn(), disconnect: vi.fn() }))
vi.mock('@/src/services', () => ({
  api: { me: fake },
  tokens: { clear: fake.clear },
  wallet: { disconnect: fake.disconnect },
}))

const ME: Me = { wallet: 'ADDRESS1', tier: 'wallet', flairs: { skr: false }, ghost: false, areaRes: 7, rooms: [] }
const { areaSizes } = copy.settings
const option = (res: 6 | 7) => `${areaSizes[res].name}. ${areaSizes[res].body}`

let client: QueryClient
const open = async () => {
  const screen = await render(
    <QueryClientProvider client={client}>
      <Settings />
    </QueryClientProvider>,
  )
  // The data layer answers on the next tick.
  await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  return screen
}

beforeEach(() => {
  vi.clearAllMocks()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  useApp.setState({
    session: { address: ME.wallet, tier: 'wallet' },
    area: { source: 'shared', cell: 'CELL' },
    ghost: false,
    skr: false,
    areaRes: 7,
  })
  fake.get.mockResolvedValue(ME)
  fake.patch.mockImplementation(async (patch) => ({ ...ME, ...patch }))
  fake.delete.mockResolvedValue(undefined)
  fake.clear.mockResolvedValue(undefined)
  fake.disconnect.mockResolvedValue(undefined)
  fakeGlance.off.mockResolvedValue(undefined)
})
afterEach(async () => {
  await cleanup()
  client.clear()
})

it('changes the area size, and shows what the server saved', async () => {
  const screen = await open()
  expect(screen.getByRole('radio', { name: option(7), checked: true })).toBeTruthy()
  const city = screen.getByRole('radio', { name: option(6), checked: false })
  expect(StyleSheet.flatten(city.props.style as ViewStyle)?.minHeight).toBeGreaterThanOrEqual(48)
  await fireEvent.press(city)
  expect(fake.patch).toHaveBeenCalledExactlyOnceWith({ areaRes: 6 })
  expect(screen.getByRole('radio', { name: option(6), checked: true })).toBeTruthy()
  // Choosing the same one again asks nothing.
  await fireEvent.press(screen.getByRole('radio', { name: option(6) }))
  expect(fake.patch).toHaveBeenCalledOnce()
})

it('keeps the old area size when saving fails', async () => {
  fake.patch.mockRejectedValue(new ApiError('NETWORK'))
  const screen = await open()
  await fireEvent.press(screen.getByRole('radio', { name: option(6) }))
  expect(screen.getByRole('alert', { name: copy.errors.unreachable })).toBeTruthy()
  expect(screen.getByRole('radio', { name: option(7), checked: true })).toBeTruthy()
})

it('shows tier, SKR and settings as the server knows them', async () => {
  fake.get.mockResolvedValue({ ...ME, tier: 'seeker', flairs: { skr: true }, ghost: true, areaRes: 6 })
  const screen = await open()
  expect(await screen.findByText(copy.welcome.seeker)).toBeTruthy()
  expect(screen.getByLabelText(copy.settings.skr)).toBeTruthy()
  expect(screen.getByRole('radio', { name: option(6), checked: true })).toBeTruthy()
  expect(useApp.getState().ghost).toBe(true)
})

it('shows no SKR sign without SKR, and none of it when signed out', async () => {
  const screen = await open()
  expect(screen.queryByLabelText(copy.settings.skr)).toBeNull()
  await act(async () => useApp.getState().signedOut())
  expect(screen.queryByRole('radio')).toBeNull()
  fake.get.mockClear()
  await act(async () => undefined)
  expect(fake.get).not.toHaveBeenCalled()
})

it('disconnect forgets the wallet, its balances and saved data', async () => {
  const forget = vi.spyOn(useSaved.getState(), 'forget')
  const screen = await open()
  client.setQueryData(['balances', ME.wallet], {})
  client.setQueryData(['token', 'MINT'], {})
  client.setQueryData(['heat', 'near'], {})
  await fireEvent.press(screen.getByRole('button', { name: copy.settings.disconnect }))
  expect(fake.clear).toHaveBeenCalledOnce()
  expect(forget).toHaveBeenCalledOnce()
  expect(useApp.getState().session).toBeNull()
  expect(client.getQueryCache().findAll({ queryKey: ['balances'] })).toEqual([])
  expect(client.getQueryCache().findAll({ queryKey: ['token'] })).toEqual([])
  expect(client.getQueryCache().findAll({ queryKey: ['heat'] })).toHaveLength(1)
})

it('delete my data also forgets the area and the map pictures', async () => {
  const screen = await open()
  client.setQueryData(['heat', 'near'], {})
  await fireEvent.press(screen.getByRole('button', { name: copy.settings.deleteData }))
  await fireEvent.press(screen.getByRole('button', { name: copy.settings.deleteYes }))
  expect(fake.delete).toHaveBeenCalledOnce()
  expect(useApp.getState()).toMatchObject({ session: null, area: null, unsureBuy: null })
  expect(client.getQueryCache().findAll({ queryKey: ['heat'] })).toEqual([])
  expect(clearAmbientCache).toHaveBeenCalledOnce()
  // Nothing keeps looking around for someone who left.
  expect(fakeGlance.off).toHaveBeenCalledOnce()
  expect(nav.replace).toHaveBeenCalledWith('/location')
})

it('turns alerts on only when the phone allows them, and off again', async () => {
  useApp.setState({ alerts: 'unset', area: { source: 'shared', cell: 'CELL' } })
  fakeGlance.on.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const screen = await open()
  const toggle = () => screen.getByLabelText(copy.settings.alerts)
  await fireEvent(toggle(), 'valueChange', true)
  expect(screen.getByText(copy.alerts.denied)).toBeTruthy()
  expect(useApp.getState().alerts).toBe('off')
  await fireEvent(toggle(), 'valueChange', true)
  expect(useApp.getState().alerts).toBe('on')
  await fireEvent(toggle(), 'valueChange', false)
  expect(fakeGlance.off).toHaveBeenCalled()
  expect(useApp.getState().alerts).toBe('off')
})

it('explains how to add the widget when the home screen does not let an app ask', async () => {
  fakeGlance.pin.mockResolvedValue(false)
  const screen = await open()
  await fireEvent.press(screen.getByRole('button', { name: copy.settings.widget }))
  expect(screen.getByText(copy.settings.widgetFailed)).toBeTruthy()
})
