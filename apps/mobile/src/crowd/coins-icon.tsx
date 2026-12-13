import Svg, { Polygon } from 'react-native-svg'
import { hexPoints } from '@/src/theme/hex-shape'
import { colors } from '@/src/theme/tokens'

/** Two coins, one in front of the other. */
export function CoinsIcon() {
  return (
    <Svg aria-hidden height={26} viewBox="0 0 26 26" width={26}>
      <Polygon
        fill={colors.heat1}
        points={hexPoints(16.5, 9.5, 7)}
        stroke={colors.ink}
        strokeLinejoin="round"
        strokeWidth={1.7}
      />
      <Polygon
        fill={colors.heat3}
        points={hexPoints(9.5, 16, 7)}
        stroke={colors.ink}
        strokeLinejoin="round"
        strokeWidth={1.7}
      />
    </Svg>
  )
}
