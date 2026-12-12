import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Polygon } from 'react-native-svg'
import type { Tier } from '@/src/api/schemas'
import { Mark } from '@/src/components'
import { hexPoints } from '@/src/theme/hex-shape'
import { colors } from '@/src/theme/tokens'

const SIZE = 60

/** The same three places as on the welcome screen: looking around, counting, and a gold ring for Seeker owners. */
export function Badge({ tier }: { tier: Tier }) {
  return (
    <View aria-hidden style={styles.badge}>
      <Svg height={SIZE} style={StyleSheet.absoluteFill} viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE}>
        <Polygon
          fill={colors.paper}
          points={hexPoints(SIZE / 2, SIZE / 2, SIZE / 2 - 2)}
          stroke={tier === 'seeker' ? colors.seekerGold : tier === 'wallet' ? colors.heat2 : colors.ink3}
          strokeLinejoin="round"
          strokeWidth={3}
        />
        {tier === 'explorer' ? (
          <Circle cx={SIZE / 2} cy={SIZE / 2} fill={colors.surface} r={8} stroke={colors.ink} strokeWidth={3} />
        ) : null}
      </Svg>
      {tier === 'explorer' ? null : <Mark size={42} />}
    </View>
  )
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', height: SIZE, justifyContent: 'center', width: SIZE },
})
