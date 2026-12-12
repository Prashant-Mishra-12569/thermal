import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, Text } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { copy } from '@/src/copy/strings'
import { colors, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

/** Goes back, or to the start when the screen was opened from a link. */
export function BackButton({ disabled = false }: { disabled?: boolean }) {
  const router = useRouter()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      style={({ pressed }) => [styles.button, (pressed || disabled) && styles.dim]}
    >
      <Svg aria-hidden height={20} viewBox="0 0 20 20" width={20}>
        <Path d="M12.5 4 L6.5 10 L12.5 16" fill="none" stroke={colors.ink} strokeLinecap="round" strokeWidth="2" />
      </Svg>
      <Text style={styles.label}>{copy.token.back}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: touch.min,
    minWidth: touch.min,
    paddingRight: spacing.md,
  },
  dim: { opacity: 0.5 },
  label: { ...typography.headline, color: colors.ink },
})
