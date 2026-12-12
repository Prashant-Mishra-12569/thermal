import { Pressable, StyleSheet, Text, View } from 'react-native'
import { colors, radius, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { ToneIcon, type Tone } from './tone-icon'

export interface BannerProps {
  message: string
  tone?: Tone
  action?: { label: string; onPress: () => void }
  testID?: string
}

/** A short notice inside the screen. Read aloud when it appears: calmly, or right away for problems. */
export function Banner({ message, tone = 'info', action, testID }: BannerProps) {
  return (
    <View style={styles.banner} testID={testID}>
      <View
        accessible
        accessibilityLabel={message}
        accessibilityLiveRegion={tone === 'risk' ? 'assertive' : 'polite'}
        accessibilityRole="alert"
        style={styles.notice}
      >
        <ToneIcon tone={tone} />
        <Text style={styles.message}>{message}</Text>
      </View>
      {action ? (
        <Pressable
          accessibilityLabel={action.label}
          accessibilityRole="button"
          onPress={action.onPress}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <Text style={styles.actionLabel}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  // Wraps, so a long message and its action never squeeze each other at large text sizes.
  banner: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
    borderRadius: radius.button,
    borderWidth: 1,
    columnGap: spacing.sm,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
  },
  notice: {
    alignItems: 'center',
    flexBasis: 200,
    flexDirection: 'row',
    flexGrow: 1,
    flexShrink: 1,
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  message: { ...typography.body, color: colors.ink, flexShrink: 1 },
  action: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: touch.min,
    minWidth: touch.min,
    paddingHorizontal: spacing.sm,
  },
  actionLabel: { ...typography.headline, color: colors.ink, textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
})
