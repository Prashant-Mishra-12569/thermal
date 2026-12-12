import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { ApiError } from '@/src/api/errors'
import { api } from '@/src/services'
import { useApp } from '@/src/state/app-store'

/** One room by its code, kept fresh while it is on screen, so a host sees people arrive. */
export function useRoom(code: string | null) {
  const signedIn = useApp((s) => s.session !== null)
  const query = useQuery({
    queryKey: ['room', code],
    queryFn: () => api.rooms.find(code ?? ''),
    enabled: signedIn && code !== null,
    refetchInterval: 15_000,
    retry: (failures, error) => failures < 1 && !(error instanceof ApiError && error.status >= 400),
  })
  const room = query.data
  useEffect(() => {
    const { room: mine } = useApp.getState()
    if (room?.joined && mine?.id === room.id) useApp.setState({ room })
  }, [room])
  return query
}
