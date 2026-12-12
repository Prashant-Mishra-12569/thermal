import { onlineManager } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

/** True once the phone has been without a network for a moment. */
export function useOffline(): boolean {
  return !useSyncExternalStore(
    (changed) => onlineManager.subscribe(changed),
    () => onlineManager.isOnline(),
  )
}
