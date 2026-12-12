import { useLocalSearchParams, useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { Banner, Button, Mark, Screen, Skeleton } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { BackButton } from '@/src/nav/back-button'
import { readRoomCode } from '@/src/rooms/code'
import { showEnd } from '@/src/rooms/time'
import { useRoom } from '@/src/rooms/use-room'
import { useRoomActions } from '@/src/rooms/use-room-actions'
import { useApp } from '@/src/state/app-store'
import { useNow } from '@/src/state/use-now'
import { colors, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

/**
 * Where a QR code, a link or an NFC sticker leads. Shows which room it is first: opening a link must never put
 * someone in a room by itself.
 */
export default function Invitation() {
  const router = useRouter()
  const code = readRoomCode(useLocalSearchParams<{ code: string }>().code)
  const { session, ghost, room: mine } = useApp()
  const now = useNow(30_000)
  const { data: room, error, isPending, refetch } = useRoom(code)
  const { busy, problem, join } = useRoomActions()

  const enter = async () => {
    if (!code || !(await join(code))) return
    useApp.getState().finishOnboarding()
    router.dismissTo('/map')
  }

  if (!code) {
    return (
      <Screen actions={<Button label={copy.rooms.joinTitle} onPress={() => router.replace('/room')} />}>
        <BackButton />
        <Text accessibilityRole="header" style={styles.title}>
          {copy.rooms.notOurs}
        </Text>
        <Text style={styles.lead}>{copy.rooms.badCode}</Text>
      </Screen>
    )
  }
  if (!session) {
    return (
      <Screen
        actions={
          <Button
            label={copy.connect.button}
            onPress={() => router.push({ pathname: '/connect', params: { room: code } })}
          />
        }
      >
        <BackButton />
        <Mark size={72} />
        <Text accessibilityRole="header" style={styles.title}>
          {copy.rooms.joinTitle}
        </Text>
        <Text style={styles.lead}>{copy.rooms.joinBody}</Text>
        <Text style={styles.lead}>{copy.rooms.signIn}</Text>
      </Screen>
    )
  }
  return (
    <Screen
      actions={
        room ? (
          <Button
            label={room.joined ? copy.rooms.openRoom : copy.rooms.join}
            loading={busy}
            onPress={() => void enter()}
          />
        ) : error ? (
          <Button label={copy.common.tryAgain} onPress={() => void refetch()} />
        ) : undefined
      }
    >
      <BackButton disabled={busy} />
      <Mark size={72} />
      {error && !room ? <Banner message={error.message} tone="caution" /> : null}
      {isPending ? <Skeleton height={44} width={220} /> : null}
      {room ? (
        <>
          <View>
            <Text style={styles.lead}>{copy.rooms.invited}</Text>
            <Text accessibilityRole="header" style={styles.title}>
              {room.name}
            </Text>
          </View>
          <View>
            <Text style={styles.body}>{copy.rooms.people(room.members)}</Text>
            <Text style={styles.body}>{copy.rooms.endsAt(showEnd(room.endsAt, now))}</Text>
          </View>
          {problem ? <Banner message={problem} tone="caution" /> : null}
          {ghost ? <Banner message={copy.rooms.ghost} /> : null}
          {mine && mine.id !== room.id ? <Banner message={copy.rooms.switching(mine.name)} /> : null}
          <Text style={[styles.body, styles.privacy]}>{copy.rooms.privacy}</Text>
        </>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  lead: { ...typography.lead, color: colors.ink2 },
  body: { ...typography.body, color: colors.ink2 },
  privacy: { marginTop: spacing.lg },
})
