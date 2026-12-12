import { useEffect, useState } from 'react'
import { AppState } from 'react-native'

/** False while another app is in front. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(() => AppState.currentState !== 'background')
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => subscription.remove()
  }, [])
  return active
}
