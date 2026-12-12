import { Image } from 'expo-image'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Path, Polygon } from 'react-native-svg'
import { hexPoints } from '@/src/theme/hex-shape'
import { colors, heatColor } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export interface TokenIconProps {
  mint: string
  label: string
  image: string | null
  size?: number
  /** From 0 to 1: how warm the ring is. Left out: a quiet grey ring. */
  heat?: number
  /** What it lies on, to cut the corners. */
  on?: 'surface' | 'paper'
}

const RING = 2.5
const GAP = 2

/** The token's picture cut to a hexagon, or its first letter until one loads. Decorative: the name is next to it. */
export function TokenIcon({ mint, label, image, size = 44, heat, on = 'surface' }: TokenIconProps) {
  const half = size / 2
  const inner = half - RING - GAP
  const box = { height: inner * 2, left: half - inner, top: half - inner, width: inner * 2 }
  return (
    <View aria-hidden style={[styles.icon, { height: size, width: size }]}>
      <View style={[styles.picture, box]}>
        <Text allowFontScaling={false} style={styles.letter}>
          {label.slice(0, 1)}
        </Text>
        {image ? <Image recyclingKey={mint} source={image} style={StyleSheet.absoluteFill} transition={150} /> : null}
      </View>
      <Svg height={size} style={StyleSheet.absoluteFill} viewBox={`0 0 ${size} ${size}`} width={size}>
        {/* Everything around the hexagon, so the picture itself needs no mask. */}
        <Path
          d={`M0 0 H${size} V${size} H0 Z M${hexPoints(half, half, inner).replaceAll(' ', ' L')} Z`}
          fill={colors[on]}
          fillRule="evenodd"
        />
        <Polygon
          fill="none"
          points={hexPoints(half, half, half - RING / 2)}
          stroke={heat === undefined ? colors.hairline : heatColor(heat)}
          strokeLinejoin="round"
          strokeWidth={RING}
        />
      </Svg>
    </View>
  )
}

const styles = StyleSheet.create({
  icon: { alignItems: 'center', justifyContent: 'center' },
  picture: { alignItems: 'center', backgroundColor: colors.hairline, justifyContent: 'center', position: 'absolute' },
  letter: { ...typography.headline, color: colors.ink2 },
})
