import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import type { MapLock as Lock } from '@/src/api/schemas'
import { Button, Nudge } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { showEnd } from '@/src/rooms/time'
import { useApp } from '@/src/state/app-store'
import { useNow } from '@/src/state/use-now'
import { spacing } from '@/src/theme/tokens'
import { FirstThree } from './first-three'

export interface MapLockProps {
  locked: Lock
  /** Asking the server to open the map. */
  opening: boolean
  /** The user read the notice and wants to see the map. */
  onAgree: () => void
}

/** Share to see: why the map near the user is closed, and the one step that opens it. */
export function MapLock({ locked, opening, onAgree }: MapLockProps) {
  const router = useRouter()
  const { area, session, ghost } = useApp()
  const now = useNow(60_000)
  const words = copy.heat.lock

  if (locked.reason === 'paused') {
    return <FirstThree body={words.paused.body(locked.until ? showEnd(locked.until, now) : null)} title={words.paused.title} />
  }
  if (locked.reason === 'notice') {
    return (
      <View style={styles.box}>
        <FirstThree body={words.notice.body} title={words.notice.title} />
        <Button label={words.notice.action} loading={opening} onPress={onAgree} />
      </View>
    )
  }
  const step =
    area?.source !== 'shared' ? (
      <Nudge {...copy.heat.nudge.area} onPress={() => router.push('/location')} />
    ) : !session ? (
      <Nudge {...copy.heat.nudge.wallet} onPress={() => router.push('/connect')} />
    ) : ghost ? (
      <Button label={words.ghost.action} onPress={() => router.push('/settings')} variant="secondary" />
    ) : null
  return (
    <View style={styles.box}>
      <FirstThree
        body={step ? words.share.body : words.waiting}
        title={session && ghost && area?.source === 'shared' ? words.ghost.title : words.share.title}
      />
      {step}
    </View>
  )
}

const styles = StyleSheet.create({ box: { gap: spacing.md } })
