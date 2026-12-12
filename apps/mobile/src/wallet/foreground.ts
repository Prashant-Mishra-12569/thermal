import { AppState } from 'react-native'

/**
 * Android may refuse to open the wallet while our app is still behind it, so wait until we are back in front.
 * Resolves false if the user does not come back in time.
 */
export function waitForForeground(timeoutMs = 30_000): Promise<boolean> {
  if (AppState.currentState === 'active') return Promise.resolve(true)
  return new Promise((resolve) => {
    const finish = (active: boolean) => {
      clearTimeout(timer)
      subscription.remove()
      resolve(active)
    }
    const timer = setTimeout(() => finish(false), timeoutMs)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') finish(true)
    })
  })
}
