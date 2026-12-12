import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NewRoom from '@/app/new-room'
import Invitation from '@/app/r/[code]'
import RoomScreen from '@/app/room'
import { ApiError } from '@/src/api/errors'
import type { Room } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { useSaved } from '@/src/saved/store'
import { useApp } from '@/src/state/app-store'
import { showEnd } from './time'

vi.mock('expo-haptics', () => ({ selectionAsync: async () => undefined }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('react-native-qrcode-svg', () => ({ default: () => null }))
const nav = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), dismissTo: vi.fn(), canGoBack: vi.fn(() => true) },
}))
vi.mock('expo-router', () => ({ useLocalSearchParams: () => nav.params, useRouter: () => nav.router }))
const fake = vi.hoisted(() => ({ create: vi.fn(), find: vi.fn(), join: vi.fn(), leave: vi.fn() }))
vi.mock('@/src/services', () => ({ api: { rooms: fake } }))

const ROOM: Room = {
  id: 'room-1',
  code: 'ABC234',
  name: 'Hall B',
  endsAt: Math.floor(Date.now() / 1000) + 3600,
  joinUrl: 'https://getthermal.pages.dev/r/ABC234',
  members: null,
  joined: false,
  host: false,
}

let client: QueryClient
const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 10)))
async function open(screen: ReactElement) {
  const view = await render(<QueryClientProvider client={client}>{screen}</QueryClientProvider>)
  await tick()
  return view
}
const press = async (button: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(button)
  await tick()
}

beforeEach(() => {
  vi.clearAllMocks()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  nav.params = { code: 'abc-234' }
  useApp.setState({ session: { address: 'A', tier: 'wallet' }, room: null, scope: 'near', ghost: false })
  fake.find.mockResolvedValue(ROOM)
  fake.join.mockResolvedValue({ ...ROOM, joined: true })
  fake.create.mockResolvedValue({ ...ROOM, joined: true, host: true })
  fake.leave.mockResolvedValue(undefined)
})
afterEach(async () => {
  await cleanup()
  client.clear()
})

describe('an invitation', () => {
  it('shows the room first, and joins only when asked', async () => {
    const view = await open(<Invitation />)
    expect(fake.find).toHaveBeenCalledWith('ABC234')
    expect(view.getByText('Hall B')).toBeTruthy()
    expect(view.getByText(copy.rooms.privacy)).toBeTruthy()
    expect(fake.join).not.toHaveBeenCalled()

    await press(view.getByRole('button', { name: copy.rooms.join }))
    expect(fake.join).toHaveBeenCalledExactlyOnceWith('ABC234')
    expect(useApp.getState()).toMatchObject({ room: { id: 'room-1' }, scope: 'room' })
    expect(nav.router.dismissTo).toHaveBeenCalledWith('/map')
  })

  it('asks for a wallet first and keeps the code', async () => {
    useApp.setState({ session: null })
    const view = await open(<Invitation />)
    expect(fake.find).not.toHaveBeenCalled()
    await press(view.getByRole('button', { name: copy.connect.button }))
    expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/connect', params: { room: 'ABC234' } })
  })

  it('says when the room has ended, and when the link is not ours', async () => {
    fake.find.mockRejectedValue(new ApiError('ROOM_ENDED', { status: 410 }))
    const ended = await open(<Invitation />)
    expect(ended.getByText(copy.errors.roomEnded)).toBeTruthy()
    expect(ended.queryByRole('button', { name: copy.rooms.join })).toBeNull()
    await cleanup()

    nav.params = { code: 'nope' }
    const wrong = await open(<Invitation />)
    expect(wrong.getByText(copy.rooms.notOurs)).toBeTruthy()
  })

  it('warns that joining leaves the other room, and stays when it fails', async () => {
    useApp.setState({ room: { ...ROOM, id: 'other', name: 'Side room', joined: true } })
    fake.join.mockRejectedValue(new ApiError('ROOM_FULL', { status: 409 }))
    const view = await open(<Invitation />)
    expect(view.getByText(copy.rooms.switching('Side room'))).toBeTruthy()
    await press(view.getByRole('button', { name: copy.rooms.join }))
    expect(view.getByText(copy.errors.roomFull)).toBeTruthy()
    expect(useApp.getState().room?.name).toBe('Side room')
    expect(nav.router.dismissTo).not.toHaveBeenCalled()
  })
})

describe('starting a room', () => {
  it('tidies the name and opens the room', async () => {
    const view = await open(<NewRoom />)
    await fireEvent.changeText(view.getByLabelText(copy.rooms.nameLabel), '  Hall   B ')
    await press(view.getByRole('button', { name: copy.rooms.hours[24] }))
    await press(view.getByRole('button', { name: copy.rooms.open }))
    expect(fake.create).toHaveBeenCalledExactlyOnceWith({ name: 'Hall B', hours: 24 })
    expect(nav.router.dismissTo).toHaveBeenCalledWith('/room')
  })

  it('refuses links and names that are too short without asking the server', async () => {
    const view = await open(<NewRoom />)
    for (const name of ['x', 'evil.com', 'https://a']) {
      await fireEvent.changeText(view.getByLabelText(copy.rooms.nameLabel), name)
      await press(view.getByRole('button', { name: copy.rooms.open }))
      expect(view.getByText(copy.rooms.badName)).toBeTruthy()
    }
    expect(fake.create).not.toHaveBeenCalled()
  })
})

describe('my room', () => {
  it('shows the code and how many are in, and lets me leave', async () => {
    useApp.setState({ room: { ...ROOM, joined: true }, scope: 'room' })
    fake.find.mockResolvedValue({ ...ROOM, joined: true, members: 5 })
    const view = await open(<RoomScreen />)
    expect(view.getByText('ABC 234')).toBeTruthy()
    expect(view.getByLabelText(copy.rooms.qr('ABC234'))).toBeTruthy()
    expect(view.getByText(copy.rooms.people(5))).toBeTruthy()
    await press(view.getByRole('button', { name: copy.rooms.leave }))
    expect(fake.leave).toHaveBeenCalledExactlyOnceWith('room-1')
    expect(useApp.getState()).toMatchObject({ room: null, scope: 'near' })
  })

  it('opens a code as soon as all six are typed, and drops what a code never has', async () => {
    const view = await open(<RoomScreen />)
    const input = view.getByLabelText(copy.rooms.codeLabel)
    await fireEvent.changeText(input, 'ab0o1c')
    expect(input.props.value).toBe('ABC')
    expect(nav.router.push).not.toHaveBeenCalled()
    await fireEvent.changeText(input, 'abc234')
    expect(nav.router.push).toHaveBeenCalledExactlyOnceWith({ pathname: '/r/[code]', params: { code: 'ABC234' } })
  })

  it('takes a pasted link', async () => {
    const view = await open(<RoomScreen />)
    await fireEvent.changeText(view.getByLabelText(copy.rooms.codeLabel), ROOM.joinUrl)
    expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/r/[code]', params: { code: 'ABC234' } })
  })
})

it('follows the server: no room there means no room here', () => {
  useApp.setState({ room: { ...ROOM, joined: true }, scope: 'room' })
  const me = { wallet: 'A', tier: 'wallet', flairs: { skr: false }, ghost: false, areaRes: 7 } as const
  useApp.getState().applyMe({ ...me, rooms: [{ ...ROOM, joined: true }] })
  expect(useApp.getState().scope).toBe('room')
  useApp.getState().applyMe({ ...me, rooms: [] })
  expect(useApp.getState()).toMatchObject({ room: null, scope: 'near' })
})

it('signing out leaves nothing of the room behind', () => {
  useApp.setState({ room: ROOM, scope: 'room' })
  useApp.getState().signedOut()
  expect(useApp.getState()).toMatchObject({ room: null, scope: 'near' })
  expect(useSaved.getState().heat).toEqual([])
})

it('says when it closes in words', () => {
  const now = new Date(2026, 11, 12, 20, 0).getTime()
  const at = (day: number) => showEnd(new Date(2026, 11, day, 9, 30).getTime() / 1000, now)
  expect(at(12)).toMatch(/^today at /)
  expect(at(13)).toMatch(/^tomorrow at /)
  expect(at(15)).toMatch(/^Tuesday at /)
})
