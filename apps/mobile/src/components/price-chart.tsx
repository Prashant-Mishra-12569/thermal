import { formatPrice } from '@thermal/shared/format'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import type { TokenBundle } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { colors, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

type Points = NonNullable<TokenBundle['chart']>

const W = 320
const H = 96
/** Room for the stroke at the edges. */
const PAD = 2

/** An SVG line through the points, placed by time and price. */
export function linePath(points: Points): string {
  const times = points.map((p) => p.t)
  const prices = points.map((p) => p.p)
  const [t0, t1] = [Math.min(...times), Math.max(...times)]
  const [low, high] = [Math.min(...prices), Math.max(...prices)]
  const x = (t: number) => PAD + ((t - t0) / (t1 - t0 || 1)) * (W - 2 * PAD)
  // A flat price is a line in the middle.
  const y = (p: number) => (high === low ? H / 2 : PAD + ((high - p) / (high - low)) * (H - 2 * PAD))
  return points.map(({ t, p }, i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(p).toFixed(1)}`).join(' ')
}

/** Price over the last 24 hours. Shows nothing when there are too few points for a line. */
export function PriceChart({ points }: { points: Points | null }) {
  if (!points || points.length < 2) return null
  const line = linePath(points)
  const prices = points.map((p) => p.p)
  const summary = copy.token.chart(formatPrice(Math.min(...prices)), formatPrice(Math.max(...prices)))
  return (
    <View style={styles.box}>
      <Svg aria-hidden style={styles.chart} viewBox={`0 0 ${W} ${H}`}>
        <Defs>
          <LinearGradient id="glow" x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0" stopColor={colors.heat3} stopOpacity="0.22" />
            <Stop offset="1" stopColor={colors.heat3} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Path d={`${line} L${W - PAD} ${H} L${PAD} ${H} Z`} fill="url(#glow)" />
        <Path d={line} fill="none" stroke={colors.heat3} strokeLinejoin="round" strokeWidth="2" />
      </Svg>
      <Text style={styles.summary}>{summary}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  box: { gap: spacing.xs },
  chart: { aspectRatio: W / H, width: '100%' },
  summary: { ...typography.caption, color: colors.ink2 },
})
