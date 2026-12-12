import { useQuery } from '@tanstack/react-query'
import { useIsFocused } from 'expo-router'
import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { ApiError } from '@/src/api/errors'
import type { OrderRequest } from '@/src/api/schemas'
import { api } from '@/src/services'
import type { Quote } from './buy'

export const REFRESH_MS = 15_000

/**
 * A fresh price every 15 seconds while the screen is in front, unless the order has a problem: that needs the
 * user to change something first. All users share one quote limit, so never ask more often than needed. Pass `paused` while the user is holding or
 * signing. An answer already on its way still arrives then, so the screen keeps showing the quote it froze.
 */
export function useQuote(pick: OrderRequest | null, { address, paused }: { address?: string; paused: boolean }) {
  const focused = useIsFocused()
  const active = useAppActive()
  return useQuery({
    queryKey: ['order', address, pick?.outputMint, pick?.payWith, pick?.usd],
    queryFn: async (): Promise<Quote> => ({ order: await api.swap.order(pick!), at: Date.now() }),
    enabled: pick !== null && address !== undefined && focused && active && !paused,
    staleTime: ({ state }) => (state.data?.order.problem ? Infinity : REFRESH_MS),
    refetchInterval: ({ state }) => (state.data?.order.problem ? false : REFRESH_MS),
    // Prices are never worth keeping, and the next round is seconds away.
    gcTime: 0,
    // Right after the wallet closes, the network can take a moment to come back.
    retry: (count, error) => count < 2 && error instanceof ApiError && error.code === 'NETWORK',
    retryDelay: (count) => (count === 0 ? 500 : 1500),
  })
}

/** What the wallet can pay with. Only for the signed-in owner. */
export function useBalances(address: string | undefined) {
  return useQuery({
    queryKey: ['balances', address],
    queryFn: api.balances,
    enabled: address !== undefined,
    staleTime: 30_000,
  })
}

function useAppActive(): boolean {
  const [active, setActive] = useState(() => AppState.currentState !== 'background')
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => subscription.remove()
  }, [])
  return active
}

/** The value once it has stopped changing, so typing does not ask for a price on every key. */
export function useSettled<T>(value: T, ms = 400): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}
