import { Pressable, StyleSheet, Text, View } from 'react-native'
import { colors, radius, spacing, touch } from '@/src/theme/tokens'
import { fonts, typography } from '@/src/theme/typography'
import { ToneIcon, type Tone } from './tone-icon'

/** Size of the icon. */
const ICON = 20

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
          <View style={styles.pill}>
            <Text style={styles.actionLabel}>{action.label}</Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
    borderRadius: radius.button,
    borderWidth: 1,
    padding: spacing.md,
  },
  notice: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing.md },
  message: { ...typography.body, color: colors.ink, flexShrink: 1 },
  // Lines up with the words. The pill is smaller than the area that reacts to a touch.
  action: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    marginBottom: -spacing.xs,
    marginLeft: ICON + spacing.md,
    minHeight: touch.min,
    minWidth: touch.min,
  },
  pill: {
    borderColor: colors.ink,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  actionLabel: { ...typography.body, color: colors.ink, fontFamily: fonts.semibold },
  pressed: { opacity: 0.6 },
})
