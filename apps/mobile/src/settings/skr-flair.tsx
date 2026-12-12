import { StyleSheet, Text, View } from 'react-native'
import Svg, { Polygon } from 'react-native-svg'
import { copy } from '@/src/copy/strings'
import { colors, radius, spacing, withAlpha } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

/** A small sign next to the tier for people who hold SKR. */
export function SkrFlair() {
  return (
    <View accessibilityLabel={copy.settings.skr} accessible style={styles.flair}>
      <Svg aria-hidden height={14} viewBox="0 0 20 20" width={14}>
        <Polygon
          fill={colors.heat3}
          points="10,1.5 17.4,5.75 17.4,14.25 10,18.5 2.6,14.25 2.6,5.75"
          stroke={colors.heat3}
          strokeLinejoin="round"
          strokeWidth={2}
        />
      </Svg>
      <Text style={styles.label}>{copy.settings.skr}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  flair: {
    alignItems: 'center',
    backgroundColor: withAlpha('heat3', 0.14),
    borderRadius: radius.chip,
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  label: { ...typography.caption, color: colors.ink },
})
