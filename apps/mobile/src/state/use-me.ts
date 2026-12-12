import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api } from '@/src/services'
import { useApp } from './app-store'

/** Refreshes tier, ghost mode, area size and SKR from the server. Until then the app store has the last known ones. */
export function useMe() {
  const address = useApp((s) => s.session?.address)
  const applyMe = useApp((s) => s.applyMe)
  const { data } = useQuery({
    queryKey: ['me', address],
    queryFn: api.me.get,
    enabled: address !== undefined,
    staleTime: 60_000,
  })
  useEffect(() => {
    if (data) applyMe(data)
  }, [data, applyMe])
}
