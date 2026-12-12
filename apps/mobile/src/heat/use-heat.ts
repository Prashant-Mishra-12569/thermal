import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { HeatQuery } from '@/src/api/schemas'
import { api } from '@/src/services'

export function useHeat({ scope, window, cell, zoom }: HeatQuery) {
  // "All" does not depend on where you are, so moving must not refetch it.
  const area = scope === 'near' ? cell : undefined
  return useQuery({
    queryKey: ['heat', scope, window, area ?? null, zoom],
    queryFn: () => api.heat({ scope, window, cell: area, zoom }),
    enabled: scope === 'all' || Boolean(area),
    staleTime: 30_000,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  })
}

export function useTrending(enabled: boolean) {
  return useQuery({ queryKey: ['trending'], queryFn: api.trending, enabled, staleTime: 5 * 60_000 })
}
