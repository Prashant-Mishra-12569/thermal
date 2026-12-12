import { StyleSheet, TextInput } from 'react-native'
import { copy } from '@/src/copy/strings'
import { colors, radius, spacing } from '@/src/theme/tokens'
import { numeric, typography } from '@/src/theme/typography'

export interface RoomCodeInputProps {
  value: string
  onChange: (text: string) => void
  onSubmit: () => void
}

export function RoomCodeInput({ value, onChange, onSubmit }: RoomCodeInputProps) {
  return (
    <TextInput
      accessibilityLabel={copy.rooms.codeLabel}
      autoCapitalize="characters"
      autoComplete="off"
      autoCorrect={false}
      // Room for a space or a dash, and for pasting the whole link.
      maxLength={60}
      onChangeText={onChange}
      onSubmitEditing={onSubmit}
      placeholder={copy.rooms.codePlaceholder}
      placeholderTextColor={colors.ink2}
      returnKeyType="go"
      style={styles.input}
      value={value}
    />
  )
}

const styles = StyleSheet.create({
  input: {
    ...typography.title,
    ...numeric,
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
    borderRadius: radius.button,
    borderWidth: 1,
    color: colors.ink,
    letterSpacing: 3,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    textAlign: 'center',
  },
})
