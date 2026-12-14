import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Polygon } from 'react-native-svg'
import { HEX_RATIO, hexPoints } from '@/src/theme/hex-shape'
import { colors } from '@/src/theme/tokens'

const COLS = 25
const R = 10
const GAP = 1.8
const STEP_X = (R * 2 + GAP) * HEX_RATIO
const STEP_Y = (R * 2 + GAP) * 0.75
/** The lit places come in this many small groups, one after the other. */
const GROUPS = 6
export const MOST = 250

type Place = { x: number; y: number }
const placeAt = (i: number): Place => {
  const row = Math.floor(i / COLS)
  return { x: R + (i % COLS) * STEP_X + (row % 2 ? STEP_X / 2 : 0), y: R + row * STEP_Y }
}

/** The same token always lights the same places. Which ones says nothing: nobody has a place of their own. */
function shuffled(count: number, seed: string): number[] {
  let state = 2166136261
  for (const letter of seed) state = Math.imul(state ^ letter.charCodeAt(0), 16777619)
  const next = () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) ^ Math.imul(state ^ (state >>> 13), 3266489909)
    return (state >>> 0) / 4294967296
  }
  const order = Array.from({ length: count }, (_, i) => i)
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[order[i], order[j]] = [order[j]!, order[i]!]
  }
  return order
}

export interface PeopleProps {
  /** How many places there are, one for each person asked. */
  size: number
  /** Bought it and still have it. */
  holding: number
  /** Bought it and let it go. */
  gone: number
  seed: string
  /** Still waiting for the answer: a wave runs through the crowd. */
  asking?: boolean
}

/** Everyone who was asked, one hexagon each. Warm: bought it. Only an outline: had it, and let it go. Decorative. */
export function People({ size, holding, gone, seed, asking = false }: PeopleProps) {
  const still = useReducedMotion()
  const count = Math.min(size, MOST)
  const rows = Math.ceil(count / COLS)
  // Every other row sits half a place to the right.
  const width = R * 2 + (COLS - 0.5) * STEP_X
  const height = R * 2 + (rows - 1) * STEP_Y
  const order = shuffled(count, seed)
  const warm = order.slice(0, holding)
  const ash = order.slice(holding, holding + gone)
  const box = `0 0 ${width.toFixed(1)} ${height.toFixed(1)}`
  const groups = Array.from({ length: GROUPS }, (_, g) =>
    asking
      ? order.filter((i) => Math.floor(((i % COLS) / COLS) * GROUPS) === g)
      : warm.filter((_, i) => i % GROUPS === g),
  )

  return (
    <View aria-hidden style={{ aspectRatio: width / height, width: '100%' }}>
      <Svg height="100%" viewBox={box} width="100%">
        {Array.from({ length: count }, (_, i) => {
          const { x, y } = placeAt(i)
          const left = ash.includes(i)
          return (
            <Polygon
              fill={left ? colors.paper : colors.hairline}
              key={i}
              points={hexPoints(x, y, left ? R - 0.8 : R)}
              stroke={left ? colors.heat3 : undefined}
              strokeWidth={left ? 1.6 : 0}
            />
          )
        })}
      </Svg>
      {groups.map((places, g) => (
        <Glow asking={asking} box={box} group={g} key={`${seed}:${asking}:${g}`} places={places} still={still} />
      ))}
    </View>
  )
}

const HEAT = [colors.heat3, colors.heat4, colors.heat2] as const

function Glow({
  places,
  group,
  box,
  asking,
  still,
}: {
  places: number[]
  group: number
  box: string
  asking: boolean
  still: boolean
}) {
  const opacity = useSharedValue(still ? (asking ? 0.4 : 1) : 0)

  useEffect(() => {
    if (still) return
    const ease = { duration: 320, easing: Easing.out(Easing.quad) }
    opacity.set(
      asking
        ? withDelay(
            group * 140,
            withRepeat(
              withSequence(withTiming(1, ease), withTiming(0, { duration: 620 }), withTiming(0, { duration: 420 })),
              -1,
            ),
          )
        : withDelay(80 + group * 90, withTiming(1, ease)),
    )
    return () => cancelAnimation(opacity)
  }, [asking, group, opacity, still])

  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }))
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Svg height="100%" viewBox={box} width="100%">
        {places.map((i) => {
          const { x, y } = placeAt(i)
          return <Polygon fill={asking ? colors.heat2 : HEAT[i % HEAT.length]} key={i} points={hexPoints(x, y, R)} />
        })}
      </Svg>
    </Animated.View>
  )
}
