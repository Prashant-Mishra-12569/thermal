import { useQuery } from '@tanstack/react-query'
import { ApiError } from '@/src/api/errors'
import { useSaved } from '@/src/saved/store'
import { api } from '@/src/services'
import { useApp } from '@/src/state/app-store'

const EVERY_MS = 60_000
const UNKNOWN = new Set<string>(['TOKEN_NOT_FOUND', 'NOT_FOUND', 'VALIDATION_ERROR'])

/** True when the server is sure this token does not exist. Anything else may be a passing problem. */
export const isUnknownToken = (error: unknown) => error instanceof ApiError && UNKNOWN.has(error.code)

/** Price, safety card and local buyers, for the area and time window picked on the map. */
export function useToken(mint: string) {
  const window = useApp((s) => s.window)
  const cell = useApp((s) => (s.scope === 'near' ? s.area?.cell : undefined))
  return useQuery({
    queryKey: ['token', mint, window, cell ?? null],
    queryFn: async () => {
      const bundle = await api.token(mint, { cell, window })
      useSaved.getState().keepToken(bundle)
      return bundle
    },
    staleTime: EVERY_MS,
    refetchInterval: EVERY_MS,
    retry: (count, error) => count < 1 && !isUnknownToken(error),
  })
}

/**
 * The last copy of this token, without the local count. Only for looking: its price and safety check can be
 * hours old, so the buy screen never gets it.
 */
export const useSavedToken = (mint: string) => useSaved((s) => s.tokens.find((t) => t.data.token.mint === mint)?.data)
