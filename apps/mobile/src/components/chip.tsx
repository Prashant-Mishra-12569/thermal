import * as Haptics from 'expo-haptics'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { colors, radius, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export interface ChipProps {
  label: string
  onPress: () => void
  selected?: boolean
  disabled?: boolean
  /** When the visible text is too short to make sense aloud, like "24h". */
  accessibilityLabel?: string
  testID?: string
}

export function Chip({ label, onPress, selected = false, disabled = false, accessibilityLabel, testID }: ChipProps) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={() => {
        // Some phones have no vibration motor. That is fine.
        Haptics.selectionAsync().catch(() => undefined)
        onPress()
      }}
      style={styles.target}
      testID={testID}
    >
      {({ pressed }) => (
        <View
          style={[styles.chip, selected && styles.selected, pressed && styles.pressed, disabled && styles.disabled]}
        >
          <Text style={[styles.label, selected && styles.selectedLabel]}>{label}</Text>
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  // The touch area is taller than the chip you see.
  target: { justifyContent: 'center', minHeight: touch.min, minWidth: touch.min },
  chip: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
    borderRadius: radius.chip,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: touch.chip,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  selected: { backgroundColor: colors.ink, borderColor: colors.ink },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.4 },
  label: { ...typography.body, color: colors.ink },
  selectedLabel: { color: colors.paper },
})
