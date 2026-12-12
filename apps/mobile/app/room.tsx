import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Share, StyleSheet, Text, View } from 'react-native'
import type { Room } from '@/src/api/schemas'
import { Banner, Button, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { BackButton } from '@/src/nav/back-button'
import { readRoomCode } from '@/src/rooms/code'
import { RoomCard } from '@/src/rooms/room-card'
import { RoomCodeInput } from '@/src/rooms/room-code-input'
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
  const [bad, setBad] = useState(false)

  // The next screen shows which room it is before anything happens.
  const open = () => {
    const code = readRoomCode(typed)
    setBad(code === null)
    if (code) router.push({ pathname: '/r/[code]', params: { code } })
  }

  return (
    <Screen>
      <BackButton />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.rooms.joinTitle}
      </Text>
      <Text style={styles.lead}>{copy.rooms.joinBody}</Text>
      <Button label={copy.rooms.scan} onPress={() => router.push('/scan')} style={styles.first} />
      <Text style={styles.or}>{copy.rooms.or}</Text>
      <RoomCodeInput
        onChange={(text) => {
          setTyped(text)
          setBad(false)
        }}
        onSubmit={open}
        value={typed}
      />
      {bad ? <Banner message={copy.rooms.badCode} tone="caution" /> : null}
      <Button disabled={typed.trim() === ''} label={copy.common.continue} onPress={open} variant="secondary" />
      <View style={styles.host}>
        <Text style={styles.headline}>{copy.rooms.hosting}</Text>
        <Button label={copy.rooms.start} onPress={() => router.push('/new-room')} variant="secondary" />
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
      <Text accessibilityRole="header" style={styles.title}>
        {room.name}
      </Text>
      <View>
        <Text style={styles.body}>{copy.rooms.people(room.members)}</Text>
        <Text style={styles.body}>{copy.rooms.endsAt(showEnd(room.endsAt, now))}</Text>
      </View>
      {problem ? <Banner message={problem} tone="caution" /> : null}
      {ghost ? <Banner message={copy.rooms.ghost} /> : null}
      <RoomCard room={room} />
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
  first: { marginTop: spacing.md },
  or: { ...typography.body, color: colors.ink2, marginTop: spacing.md },
  host: { gap: spacing.md, marginTop: spacing.huge },
})
