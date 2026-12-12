import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { Banner, Button, Screen, Segmented } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { BackButton } from '@/src/nav/back-button'
import { Ticket } from '@/src/rooms/ticket'
import { showEnd } from '@/src/rooms/time'
import { useRoomActions } from '@/src/rooms/use-room-actions'
import { useApp } from '@/src/state/app-store'
import { useNow } from '@/src/state/use-now'
import { colors, spacing, withAlpha } from '@/src/theme/tokens'
import { fonts, typography } from '@/src/theme/typography'

const HOURS = [4, 8, 24, 72] as const
const LENGTHS = HOURS.map((value) => ({ value, label: copy.rooms.hours[value] }))
/** The same rule as the server. */
const NAME = /^[\p{L}\p{M}\p{N} '’&+#!?(),-]{2,40}$/u

export default function NewRoom() {
  const router = useRouter()
  const room = useApp((s) => s.room)
  const now = useNow(30_000)
  const [name, setName] = useState('')
  const [hours, setHours] = useState<(typeof HOURS)[number]>(8)
  const { busy, problem, setProblem, create } = useRoomActions()

  const open = async () => {
    const clean = name.normalize('NFC').replace(/\s+/g, ' ').trim()
    if (!NAME.test(clean)) return setProblem(copy.rooms.badName)
    if (await create(clean, hours)) router.dismissTo('/room')
  }

  return (
    <Screen
      actions={
        <Button disabled={name.trim() === ''} label={copy.rooms.open} loading={busy} onPress={() => void open()} />
      }
    >
      <BackButton disabled={busy} />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.rooms.newTitle}
      </Text>
      <Text style={styles.lead}>{copy.rooms.newBody}</Text>
      <View style={styles.ticket}>
        <Ticket
          lines={[copy.rooms.endsAt(showEnd(now / 1000 + hours * 3600, now))]}
          lit={1}
          title={
            <TextInput
              accessibilityLabel={copy.rooms.nameLabel}
              editable={!busy}
              maxLength={40}
              onChangeText={(text) => {
                setName(text)
                setProblem(null)
              }}
              onSubmitEditing={() => void open()}
              placeholder={copy.rooms.namePlaceholder}
              placeholderTextColor={withAlpha('paper', 0.6)}
              returnKeyType="done"
              selectionColor={colors.heat3}
              style={styles.input}
              value={name}
            />
          }
        >
          <Text style={styles.section}>{copy.rooms.howLong}</Text>
          <Segmented disabled={busy} even onChange={setHours} options={LENGTHS} value={hours} />
        </Ticket>
      </View>
      {problem ? <Banner message={problem} tone="caution" /> : null}
      {room ? <Banner message={copy.rooms.switching(room.name)} /> : null}
      <Text style={styles.body}>{copy.rooms.privacy}</Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  lead: { ...typography.lead, color: colors.ink2 },
  body: { ...typography.body, color: colors.ink2 },
  section: { ...typography.headline, color: colors.ink, marginBottom: spacing.md },
  ticket: { marginVertical: spacing.md },
  input: {
    borderBottomColor: withAlpha('paper', 0.35),
    borderBottomWidth: 1.5,
    color: colors.paper,
    fontFamily: fonts.display,
    fontSize: 36,
    paddingHorizontal: 0,
    paddingVertical: spacing.xs,
  },
})
