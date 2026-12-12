import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { Banner, Button, Chip, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { BackButton } from '@/src/nav/back-button'
import { useRoomActions } from '@/src/rooms/use-room-actions'
import { useApp } from '@/src/state/app-store'
import { colors, radius, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const HOURS = [4, 8, 24, 72] as const
/** The same rule as the server. */
const NAME = /^[\p{L}\p{M}\p{N} '’&+#!?(),-]{2,40}$/u

export default function NewRoom() {
  const router = useRouter()
  const room = useApp((s) => s.room)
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
      <Text style={styles.section}>{copy.rooms.nameLabel}</Text>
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
        placeholderTextColor={colors.ink2}
        returnKeyType="done"
        style={styles.input}
        value={name}
      />
      <Text style={styles.section}>{copy.rooms.howLong}</Text>
      <View style={styles.chips}>
        {HOURS.map((h) => (
          <Chip
            disabled={busy}
            key={h}
            label={copy.rooms.hours[h]}
            onPress={() => setHours(h)}
            selected={hours === h}
          />
        ))}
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
  section: { ...typography.headline, color: colors.ink, marginTop: spacing.lg },
  chips: { columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap' },
  input: {
    ...typography.title,
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
    borderRadius: radius.button,
    borderWidth: 1,
    color: colors.ink,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
})
