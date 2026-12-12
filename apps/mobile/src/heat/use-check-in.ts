import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { AppState } from 'react-native'
import { getMyCell } from '@/src/location/cell'
import { api } from '@/src/services'
import { useApp } from '@/src/state/app-store'

const EVERY_MS = 10 * 60_000

/** While the map is open, refreshes the rough area every 10 minutes. Never runs in the background. */
export function useCheckIn() {
  const queryClient = useQueryClient()
  const sharing = useApp((s) => s.area?.source === 'shared')
  const signedIn = useApp((s) => s.session !== null)
  const ghost = useApp((s) => s.ghost)

  useEffect(() => {
    if (!sharing) return
    let last = 0
    let stopped = false

    async function checkIn() {
      if (AppState.currentState !== 'active' || Date.now() - last < EVERY_MS) return
      last = Date.now()
      const area = await getMyCell({ ask: false })
      if (stopped || area.status !== 'ok') return
      useApp.getState().setArea({ source: 'shared', cell: area.cell })
      if (!signedIn || ghost) return
      try {
        await api.checkIn(area.cell)
        await queryClient.invalidateQueries({ queryKey: ['heat'] })
      } catch {
        // Offline, or checked in a moment ago. The next round tries again.
      }
    }

    void checkIn()
    const timer = setInterval(() => void checkIn(), 60_000)
    const subscription = AppState.addEventListener('change', () => void checkIn())
    return () => {
      stopped = true
      clearInterval(timer)
      subscription.remove()
    }
  }, [sharing, signedIn, ghost, queryClient])
}
