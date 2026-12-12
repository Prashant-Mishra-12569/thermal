import { useEffect, useState } from 'react'
import { useApp } from './app-store'

/** True once saved settings are back from storage. Gives up after a second, so the app always opens. */
export function useAppReady(): boolean {
  const [ready, setReady] = useState(() => useApp.persist.hasHydrated())
  useEffect(() => {
    if (ready) return
    const timer = setTimeout(() => setReady(true), 1000)
    const stop = useApp.persist.onFinishHydration(() => setReady(true))
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [ready])
  return ready
}
