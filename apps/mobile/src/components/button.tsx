import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native'
import { colors, radius, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export type ButtonVariant = 'primary' | 'secondary' | 'text' | 'danger'

export interface ButtonProps {
  label: string
  onPress: () => void
  variant?: ButtonVariant
  disabled?: boolean
  loading?: boolean
  /** Why we are waiting, for example "Waiting for your wallet…". */
  loadingLabel?: string
  accessibilityHint?: string
  style?: StyleProp<ViewStyle>
  testID?: string
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  loadingLabel = label,
  accessibilityHint,
  style,
  testID,
}: ButtonProps) {
  const inactive = disabled || loading
  const text = loading ? loadingLabel : label
  const color = TEXT_COLORS[variant]

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={text}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: inactive }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        pressed && styles.pressed,
        disabled && !loading && styles.disabled,
        style,
      ]}
      testID={testID}
    >
      {loading ? <ActivityIndicator color={color} size="small" /> : null}
      <Text style={[styles.label, { color }]}>{text}</Text>
    </Pressable>
  )
}

const TEXT_COLORS: Record<ButtonVariant, string> = {
  primary: colors.paper,
  secondary: colors.ink,
  text: colors.ink2,
  danger: colors.surface,
}

const styles = StyleSheet.create({
  // Minimum height, never a fixed one, so large text can grow the button.
  base: {
    alignItems: 'center',
    borderRadius: radius.button,
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'center',
    minHeight: touch.button,
    minWidth: touch.min,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  primary: { backgroundColor: colors.ink },
  secondary: { backgroundColor: colors.surface, borderColor: colors.hairline, borderWidth: 1 },
  text: {},
  danger: { backgroundColor: colors.risk },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.4 },
  label: { ...typography.headline, flexShrink: 1, textAlign: 'center' },
})
