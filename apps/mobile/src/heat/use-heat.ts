import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { HeatQuery } from '@/src/api/schemas'
import { useOffline } from '@/src/offline/use-offline'
import { findHeat, useSaved } from '@/src/saved/store'
import { api } from '@/src/services'
import { useApp } from '@/src/state/app-store'

/**
 * The map and the list. `heat` is the newest answer we have for this view: fresh, saved, or, for the moment
 * a new one is loading, the one that was on screen. `fresh` is true once it came from the server just now.
 */
export function useHeat({ scope, window, cell: from, zoom }: HeatQuery) {
  const offline = useOffline()
  // "All" does not depend on where you are, so moving must not refetch it.
  const cell = scope === 'near' ? from : undefined
  const view = { scope, window, cell: cell ?? null, zoom }
  const saved = useSaved((s) => findHeat(s.heat, view))?.data
  const query = useQuery({
    queryKey: ['heat', scope, window, cell ?? null, zoom],
    queryFn: async () => {
      const data = await api.heat({ scope, window, cell, zoom })
      // The user may have deleted their data, or moved, while this was on its way.
      if (scope === 'all' || useApp.getState().area?.cell === cell) {
        useSaved.getState().keepHeat({ ...view, at: Date.now(), data })
      }
      return data
    },
    enabled: scope === 'all' || Boolean(cell),
    staleTime: 30_000,
    refetchInterval: 60_000,
    // Offline nothing would replace it, and it may be about another place or time.
    placeholderData: offline ? undefined : keepPreviousData,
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
    loading: heat === undefined && query.isPending,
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
