import { useQuery } from '@tanstack/react-query'
import { ApiError } from '@/src/api/errors'
import type { HeatQuery } from '@/src/api/schemas'
import { useOffline } from '@/src/offline/use-offline'
import { findHeat, useSaved } from '@/src/saved/store'
import { api } from '@/src/services'
import { useApp } from '@/src/state/app-store'

/**
 * The map and the list. `heat` is the newest answer we have for this view: fresh, saved, or, for the moment
 * a new one is loading, the one that was on screen. `fresh` is true once it came from the server just now.
 */
export function useHeat({ scope, window, cell: from, room: roomId, zoom }: HeatQuery, { on = true } = {}) {
  const offline = useOffline()
  // "All" does not depend on where you are, so moving must not refetch it.
  const cell = scope === 'near' ? from : undefined
  const room = scope === 'room' ? roomId : undefined
  // A room is only for the people in it, so it is never kept on the phone.
  const view = scope === 'room' ? null : { scope, window, cell: cell ?? null, zoom }
  const saved = useSaved((s) => view && findHeat(s.heat, view))?.data
  const enabled = on && (scope === 'all' || Boolean(cell ?? room))
  const query = useQuery({
    // A room has no map, so zooming must not load it again.
    queryKey: ['heat', scope, window, room ?? null, cell ?? null, room ? null : zoom],
    queryFn: async () => {
      const data = await api.heat({ scope, window, cell, room, zoom }).catch((error: unknown) => {
        // The room closed, or the user left it on another phone.
        const code = error instanceof ApiError ? error.code : null
        const gone = code === 'ROOM_ENDED' || code === 'ROOM_NOT_FOUND'
        if (gone && useApp.getState().room?.id === room) useApp.getState().setRoom(null)
        throw error
      })
      // The user may have deleted their data, or moved, while this was on its way.
      if (view && (scope === 'all' || useApp.getState().area?.cell === cell)) {
        useSaved.getState().keepHeat({ ...view, at: Date.now(), data })
      }
      return data
    },
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    // Offline nothing would replace it, and it may be about another place or time.
    // And a room must never show anyone else's buys, nor the other way round.
    placeholderData: (last, query) => (offline || (query?.queryKey[3] ?? null) !== (room ?? null) ? undefined : last),
  })
  const fresh = query.data !== undefined && !query.isPlaceholderData
  const heat = fresh ? query.data : (saved ?? query.data)
  return {
    heat,
    fresh,
    offline,
    error: query.error,
    /** Unix seconds of the last failed refresh. */
    failedAt: Math.floor(query.errorUpdatedAt / 1000),
    loading: enabled && heat === undefined && query.isPending,
    retry: () => void query.refetch(),
  }
}

export function useTrending(enabled: boolean) {
  const saved = useSaved((s) => s.trending?.data)
  const { data } = useQuery({
    queryKey: ['trending'],
    queryFn: async () => {
      const trending = await api.trending()
      useSaved.getState().keepTrending(trending)
      return trending
    },
    enabled,
    staleTime: 5 * 60_000,
  })
  return data ?? saved
}
