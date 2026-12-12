import { useEffect, useState } from 'react'
import { useSaved } from '@/src/saved/store'
import { useApp } from './app-store'

const STORES = [useApp, useSaved]
const allRestored = () => STORES.every((store) => store.persist.hasHydrated())

/** True once saved settings and the last map are back from storage. Gives up after a second, so the app always opens. */
export function useAppReady(): boolean {
  const [ready, setReady] = useState(allRestored)
  useEffect(() => {
    if (ready) return
    const timer = setTimeout(() => setReady(true), 1000)
    const stops = STORES.map((store) =>
      store.persist.onFinishHydration(() => {
        if (allRestored()) setReady(true)
      }),
    )
    return () => {
      clearTimeout(timer)
      for (const stop of stops) stop()
    }
  }, [ready])
  return ready
}
