import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { Room } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { api } from '@/src/services'
import { useApp } from '@/src/state/app-store'

/** Entering and leaving rooms, one at a time, with words for what went wrong. */
export function useRoomActions() {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  /** Null when it did not work. */
  async function run<T>(action: () => Promise<T>): Promise<T | null> {
    setBusy(true)
    setProblem(null)
    try {
      // An older answer about me still says which room I was in before.
      await queryClient.cancelQueries({ queryKey: ['me'] })
      return await action()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : copy.states.unknownError)
      return null
    } finally {
      setBusy(false)
      void queryClient.invalidateQueries({ queryKey: ['me'] })
    }
  }

  const enter = (action: () => Promise<Room>) =>
    run(async () => {
      const room = await action()
      useApp.getState().setRoom(room)
      queryClient.setQueryData(['room', room.code], room)
      return room
    })

  return {
    busy,
    problem,
    setProblem,
    join: (code: string) => enter(() => api.rooms.join(code)),
    create: (name: string, hours: number) => enter(() => api.rooms.create({ name, hours })),
    leave: (room: Room) =>
      run(async () => {
        await api.rooms.leave(room.id)
        useApp.getState().setRoom(null)
        queryClient.removeQueries({ queryKey: ['heat', 'room'] })
        return true
      }),
  }
}
