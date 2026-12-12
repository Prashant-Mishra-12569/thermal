import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

/** True while TalkBack or another screen reader is on. */
export function useScreenReader(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let stopped = false
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setOn)
    AccessibilityInfo.isScreenReaderEnabled().then(
      (enabled) => {
        if (!stopped) setOn(enabled)
      },
      () => undefined,
    )
    return () => {
      stopped = true
      subscription.remove()
    }
  }, [])
  return on
}
