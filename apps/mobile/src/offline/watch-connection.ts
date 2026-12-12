import NetInfo, { type NetInfoState } from '@react-native-community/netinfo'
import { onlineManager } from '@tanstack/react-query'
import { AppState } from 'react-native'

/** Short gaps, like changing from Wi-Fi to mobile data, are not worth a message. */
const SETTLE_MS = 1500

/** Tells the data layer when there is a network. It then waits while offline and refreshes when it is back. */
export function watchConnection() {
  onlineManager.setEventListener((setOnline) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // "Connected but no internet" can be wrong, so that case is left to the requests themselves.
    const apply = ({ isConnected }: NetInfoState) => {
      clearTimeout(timer)
      if (isConnected === false) timer = setTimeout(() => setOnline(false), SETTLE_MS)
      else setOnline(true)
    }
    const stop = NetInfo.addEventListener(apply)
    // Android closes our network in the background and does not always say when it opens again.
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void NetInfo.refresh().then(apply, () => undefined)
    })
    return () => {
      clearTimeout(timer)
      stop()
      app.remove()
    }
  })
}
