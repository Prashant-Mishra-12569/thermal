import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path, Polygon } from 'react-native-svg'
import { hexPoints } from '@/src/theme/hex-shape'
import { colors, radius, spacing, touch, withAlpha } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export function Chevron() {
  return (
    <Svg aria-hidden height={16} viewBox="0 0 16 16" width={16}>
      <Path d="M6 3.5 L10.5 8 L6 12.5" fill="none" stroke={colors.ink2} strokeLinecap="round" strokeWidth={1.8} />
    </Svg>
  )
}

/** One helpful next step, as a single row to tap. Never for problems: those get a Banner. */
export function Nudge({ title, body, onPress }: { title: string; body: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityHint={body}
      accessibilityLabel={title}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {/* An empty place on the map: yours. */}
      <Svg aria-hidden height={32} viewBox="0 0 32 32" width={32}>
        <Polygon
          fill={withAlpha('heat2', 0.18)}
          points={hexPoints(16, 16, 14)}
          stroke={colors.heat3}
          strokeDasharray="4 3"
          strokeLinejoin="round"
          strokeWidth={1.8}
        />
        <Path d="M16 11 V21 M11 16 H21" stroke={colors.heat3} strokeLinecap="round" strokeWidth={2} />
      </Svg>
      <View style={styles.words}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
      </View>
      <Chevron />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    backgroundColor: withAlpha('heat1', 0.22),
    borderRadius: radius.button,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: touch.button,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  pressed: { opacity: 0.7 },
  words: { flex: 1 },
  title: { ...typography.headline, color: colors.ink, fontSize: 15, lineHeight: 20 },
  body: { ...typography.caption, color: colors.ink2 },
})
