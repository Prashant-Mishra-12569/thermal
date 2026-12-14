import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import type { MapLock } from '@/src/api/schemas'
import { api } from '@/src/services'
import { useApp } from '@/src/state/app-store'

/**
 * Share to see. The server keeps the nearby map closed until the user opens it, and opening it counts their buys
 * in their area for the next 24 hours. Once they agreed to that, it opens again by itself whenever the 24 hours
 * are over and they are still sharing.
 */
export function useMapPass(locked: MapLock | undefined) {
  const queryClient = useQueryClient()
  const agreed = useApp((s) => s.mapAgreed)
  const signedIn = useApp((s) => s.session !== null)
  const [opening, setOpening] = useState(false)

  const open = useCallback(async () => {
    setOpening(true)
    try {
      await api.map.open()
      await queryClient.invalidateQueries({ queryKey: ['heat'] })
    } catch {
      // Offline. The next answer still says it is closed, with the button to try again.
    } finally {
      setOpening(false)
    }
  }, [queryClient])

  const notice = locked?.reason === 'notice'
  useEffect(() => {
    if (notice && agreed && signedIn) void open()
  }, [notice, agreed, signedIn, open])

  return {
    opening,
    /** The user read the notice and wants to see the map. */
    agree: () => {
      if (useApp.getState().mapAgreed) void open()
      else useApp.getState().agreeToMap()
    },
  }
}
