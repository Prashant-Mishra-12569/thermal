import { timeAgo } from '@thermal/shared/format'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Polygon } from 'react-native-svg'
import { copy } from '@/src/copy/strings'
import { useNow } from '@/src/state/use-now'
import { colors, elevation, radius, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

/** A calm line that says we are offline and how old the things on screen are. `updatedAt` is unix seconds. */
export function OfflineNote({ updatedAt }: { updatedAt: number | undefined }) {
  const now = useNow(30_000)
  const words = updatedAt === undefined ? copy.states.offlineEmpty : copy.states.offline(timeAgo(now / 1000, updatedAt))
  return (
    <View accessibilityLabel={words} accessibilityLiveRegion="polite" accessible style={styles.note}>
      <HollowHex />
      <Text style={styles.words}>{words}</Text>
    </View>
  )
}

/** Same language as the safety picture: a dashed outline means "we can't see this right now". */
function HollowHex() {
  return (
    <Svg aria-hidden height={20} viewBox="0 0 20 20" width={20}>
      <Polygon
        fill="none"
        points="10,1.5 17.4,5.75 17.4,14.25 10,18.5 2.6,14.25 2.6,5.75"
        stroke={colors.ink}
        strokeDasharray="3 2.4"
        strokeLinejoin="round"
        strokeWidth={1.6}
      />
    </Svg>
  )
}

const styles = StyleSheet.create({
  note: {
    ...elevation.card,
    alignItems: 'center',
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderRadius: radius.button,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  words: { ...typography.body, color: colors.ink, flexShrink: 1 },
})
