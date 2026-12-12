import { StyleSheet, Text, View } from 'react-native'
import Svg, { Polygon } from 'react-native-svg'
import { hexPoints } from '@/src/theme/hex-shape'
import { colors, spacing, withAlpha } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const SEATS = [
  { x: 24, y: 23, lit: true },
  { x: 60, y: 23, lit: false },
  { x: 42, y: 54, lit: false },
]

/** Quiet, and why: it takes three people to light up a place. One of them is you. */
export function FirstThree({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.row}>
      <Svg aria-hidden height={78} viewBox="0 0 84 78" width={84}>
        {SEATS.map(({ x, y, lit }) => (
          <Polygon
            fill={lit ? colors.heat2 : withAlpha('heat1', 0.25)}
            key={`${x}:${y}`}
            points={hexPoints(x, y, 18)}
            stroke={lit ? colors.heat2 : colors.heat3}
            strokeDasharray={lit ? undefined : '4.5 3.5'}
            strokeLinejoin="round"
            strokeWidth={lit ? 3 : 1.6}
          />
        ))}
      </Svg>
      <View style={styles.words}>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <Text style={styles.body}>{body}</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.sm },
  words: { flex: 1, gap: 2 },
  title: { ...typography.headline, color: colors.ink },
  body: { ...typography.body, color: colors.ink2 },
})
