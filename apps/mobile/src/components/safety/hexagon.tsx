import { useEffect } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
} from 'react-native-reanimated'
import Svg, { Defs, Polygon, RadialGradient, Stop } from 'react-native-svg'
import { copy } from '@/src/copy/strings'
import { colors, motion } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { SIDES, type SideLevel } from './sides'

const RADIUS = 84
const WIDTH = 340
const HEIGHT = 232
/** How far a side has broken away from the rest. */
const GAP: Record<SideLevel, number> = { ok: 0, none: 0, warn: 8, risk: 18 }
const SCATTER = 26
const LABEL_WIDTH = 88

const polar = (r: number, degrees: number) => {
  const a = (degrees * Math.PI) / 180
  return [r * Math.cos(a), r * Math.sin(a)] as const
}
/** Sides go clockwise, starting at the top right. */
const direction = (side: number) => -60 + side * 60

/** One side of a pointy-top hexagon around 0,0, with the centre left open. */
function sidePoints(side: number, radius: number): string {
  const d = direction(side)
  // A hair outwards, so neighbours do not overlap at the rounded corners.
  const [dx, dy] = polar(radius * 0.022, d)
  const corners = [
    polar(radius * 0.2, d - 30),
    polar(radius, d - 30),
    polar(radius, d + 30),
    polar(radius * 0.2, d + 30),
  ]
  return corners.map(([x, y]) => `${x + dx},${y + dy}`).join(' ')
}

/**
 * The token as one hexagon. Sound sides stay dark and closed. Problem sides run hot and break away, so the
 * shape alone already tells the story, without relying on colour.
 */
export function SafetyHexagon({ levels }: { levels: readonly SideLevel[] }) {
  const label = levels
    .map((level, i) => `${copy.safety.sides[SIDES[i]!.key]}: ${copy.safety.sideLevel[level]}`)
    .join(', ')
  return (
    <View accessibilityLabel={label} accessibilityRole="image" accessible style={styles.box}>
      {levels.map((level, i) => (
        <Side key={SIDES[i]!.key} level={level} side={i} />
      ))}
      {levels.map((level, i) => (
        <SideLabel key={SIDES[i]!.key} level={level} side={i} />
      ))}
    </View>
  )
}

function Side({ side, level }: { side: number; level: SideLevel }) {
  const reduceMotion = useReducedMotion()
  const settled = useSharedValue(reduceMotion ? 1 : 0)
  const [ux, uy] = polar(1, direction(side))
  const gap = GAP[level]

  useEffect(() => {
    if (!reduceMotion) settled.value = withDelay(side * 45, withSpring(1, motion.spring))
  }, [reduceMotion, settled, side])

  const style = useAnimatedStyle(() => {
    const distance = gap + (1 - settled.value) * SCATTER
    return {
      opacity: Math.min(1, settled.value * 2),
      transform: [{ translateX: ux * distance }, { translateY: uy * distance }],
    }
  })

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Svg height={HEIGHT} viewBox={`${-WIDTH / 2} ${-HEIGHT / 2} ${WIDTH} ${HEIGHT}`} width={WIDTH}>
        {level === 'warn' || level === 'risk' ? <Heat level={level} /> : null}
        <SideShape level={level} radius={RADIUS} side={side} />
      </Svg>
    </Animated.View>
  )
}

function Heat({ level }: { level: 'warn' | 'risk' }) {
  const stops =
    level === 'warn'
      ? ([0.2, colors.heat0, 0.62, colors.heat1, 1, colors.heat2] as const)
      : ([0.2, colors.heat1, 0.55, colors.heat3, 1, colors.heat4] as const)
  return (
    <Defs>
      <RadialGradient
        cx="0"
        cy="0"
        gradientUnits="userSpaceOnUse"
        id={level}
        r={RADIUS * (level === 'warn' ? 1.08 : 1.2)}
      >
        <Stop offset={stops[0]} stopColor={stops[1]} />
        <Stop offset={stops[2]} stopColor={stops[3]} />
        <Stop offset={stops[4]} stopColor={stops[5]} />
      </RadialGradient>
    </Defs>
  )
}

function SideShape({ side, level, radius }: { side: number; level: SideLevel; radius: number }) {
  const points = sidePoints(side, radius)
  if (level === 'none') {
    return (
      <Polygon
        fill="none"
        points={points}
        stroke={colors.ink3}
        strokeDasharray="3 4"
        strokeLinejoin="round"
        strokeWidth={1.5}
      />
    )
  }
  const paint = level === 'ok' ? colors.ink : `url(#${level})`
  return <Polygon fill={paint} points={points} stroke={paint} strokeLinejoin="round" strokeWidth={radius * 0.05} />
}

function SideLabel({ side, level }: { side: number; level: SideLevel }) {
  const apothem = RADIUS * Math.cos(Math.PI / 6)
  const [x, y] = polar(apothem + GAP[level] + 12, direction(side))
  const right = x > 0
  return (
    <Text
      // The diagram is drawn to size, so its labels are too. The list below repeats everything and does scale.
      allowFontScaling={false}
      style={[
        styles.label,
        level === 'warn' || level === 'risk' ? styles.labelOn : null,
        {
          left: WIDTH / 2 + x - (right ? 0 : LABEL_WIDTH),
          textAlign: right ? 'left' : 'right',
          top: HEIGHT / 2 + y - 10,
        },
      ]}
    >
      {copy.safety.sides[SIDES[side]!.key]}
    </Text>
  )
}

/** Small copy of the hexagon with one side lit, to tie a problem to its place in the big one. */
export function SideGlyph({ side, level }: { side: number; level: 'warn' | 'risk' }) {
  const [x, y] = polar(level === 'risk' ? 5 : 3, direction(side))
  return (
    <Svg aria-hidden height={36} viewBox="-30 -30 60 60" width={36}>
      {SIDES.map(({ key }, i) => {
        const lit = i === side
        const paint = lit ? (level === 'risk' ? colors.heat4 : colors.heat2) : colors.hairline
        return (
          <Polygon
            fill={paint}
            key={key}
            points={sidePoints(i, 22)}
            stroke={paint}
            strokeLinejoin="round"
            strokeWidth={1.5}
            transform={lit ? `translate(${x} ${y})` : undefined}
          />
        )
      })}
    </Svg>
  )
}

const styles = StyleSheet.create({
  box: { alignSelf: 'center', height: HEIGHT, width: WIDTH },
  label: {
    ...typography.body,
    color: colors.ink2,
    fontSize: 14,
    lineHeight: 20,
    position: 'absolute',
    width: LABEL_WIDTH,
  },
  labelOn: { ...typography.headline, color: colors.ink, fontSize: 14, lineHeight: 20 },
})
