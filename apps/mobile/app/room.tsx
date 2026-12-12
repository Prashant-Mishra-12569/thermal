import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Share, StyleSheet, Text, View } from 'react-native'
import type { Room } from '@/src/api/schemas'
import { Banner, Button, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { BackButton } from '@/src/nav/back-button'
import { RoomCodeInput } from '@/src/rooms/room-code-input'
import { RoomPass, Ticket } from '@/src/rooms/ticket'
import { showEnd } from '@/src/rooms/time'
import { useRoom } from '@/src/rooms/use-room'
import { useRoomActions } from '@/src/rooms/use-room-actions'
import { useApp } from '@/src/state/app-store'
import { useNow } from '@/src/state/use-now'
import { colors, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

/** The room the user is in, or a way into one. */
export default function RoomScreen() {
  const room = useApp((s) => s.room)
  const signedIn = useApp((s) => s.session !== null)
  if (!signedIn) return <SignInFirst />
  return room ? <MyRoom room={room} /> : <NoRoom />
}

function SignInFirst() {
  const router = useRouter()
  return (
    <Screen
      actions={
        <Button
          label={copy.connect.button}
          onPress={() => router.push({ pathname: '/connect', params: { room: '' } })}
        />
      }
    >
      <BackButton />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.rooms.joinTitle}
      </Text>
      <Text style={styles.lead}>{copy.rooms.joinBody}</Text>
      <Text style={styles.lead}>{copy.rooms.signIn}</Text>
    </Screen>
  )
}

function NoRoom() {
  const router = useRouter()
  const [typed, setTyped] = useState('')
  // The next screen shows which room it is before anything happens.
  const open = (code: string) => router.push({ pathname: '/r/[code]', params: { code } })

  return (
    <Screen
      actions={
        <>
          <Button label={copy.rooms.scan} onPress={() => router.push('/scan')} />
          <Button label={copy.rooms.start} onPress={() => router.push('/new-room')} variant="secondary" />
        </>
      }
    >
      <BackButton />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.rooms.joinTitle}
      </Text>
      <Text style={styles.lead}>{copy.rooms.joinBody}</Text>
      <View style={styles.code}>
        <Text style={styles.headline}>{copy.rooms.typeCode}</Text>
        <RoomCodeInput onChange={setTyped} onComplete={open} value={typed} />
        <Text style={styles.body}>{copy.rooms.codeHint}</Text>
      </View>
    </Screen>
  )
}

function MyRoom({ room }: { room: Room }) {
  const router = useRouter()
  const ghost = useApp((s) => s.ghost)
  const setScope = useApp((s) => s.setScope)
  const now = useNow(30_000)
  const { busy, problem, leave } = useRoomActions()
  useRoom(room.code)

  const share = () =>
    void Share.share({ message: copy.rooms.shareMessage(room.name, room.joinUrl) }).catch(() => undefined)
  const see = () => {
    setScope('room')
    router.dismissTo('/map')
  }

  return (
    <Screen
      actions={
        <>
          <Button label={copy.rooms.see} onPress={see} />
          <Button label={copy.rooms.share} onPress={share} variant="secondary" />
        </>
      }
    >
      <BackButton />
      {problem ? <Banner message={problem} tone="caution" /> : null}
      {ghost ? <Banner message={copy.rooms.ghost} /> : null}
      <Ticket
        lines={[copy.rooms.people(room.members), copy.rooms.endsAt(showEnd(room.endsAt, now))]}
        lit={room.members ?? 1}
        title={room.name}
      >
        <RoomPass room={room} />
      </Ticket>
      <Text style={styles.body}>{copy.rooms.privacy}</Text>
      <Button label={copy.rooms.leave} loading={busy} onPress={() => void leave(room)} variant="text" />
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  lead: { ...typography.lead, color: colors.ink2 },
  body: { ...typography.body, color: colors.ink2 },
  headline: { ...typography.headline, color: colors.ink },
  code: { gap: spacing.md, marginTop: spacing.xxl },
})
