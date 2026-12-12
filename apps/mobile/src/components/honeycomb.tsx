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
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Polygon } from 'react-native-svg'
import { HEX_RATIO, hexPoints } from '@/src/theme/hex-shape'
import { colors, heatColor, motion, screenPadding } from '@/src/theme/tokens'
import { Mark } from './hex'

/** Who sits in the middle: nobody yet, someone looking around, or someone who counts. */
export type Seat = 'empty' | 'you' | 'explorer' | 'wallet' | 'seeker'

const R = 36
const GAP = 5
const RINGS = 5
/** Rows of whole tiles above and below the middle, so the comb ends in its own shape and not in a cut. */
const ROWS = 2
const ROW_STEP = (R + GAP / 2) * 1.5
const HEIGHT = Math.ceil(2 * (ROWS * ROW_STEP + R) + 8)
/** Wider than most phones: what sticks out is cut off. */
const WIDTH = 640
/** Warmth by distance from the middle. The outside fades into the paper. */
const RING_HEAT = [1, 0.98, 0.78, 0.5, 0.26, 0.05]
const RING_OPACITY = [1, 1, 0.9, 0.7, 0.5, 0.35]

interface Tile {
  x: number
  y: number
  ring: number
  heat: number
}

const COMB: Tile[] = (() => {
  const step = (R + GAP / 2) * 2
  const all: Tile[] = []
  for (let q = -RINGS; q <= RINGS; q++) {
    for (let r = -ROWS; r <= ROWS; r++) {
      const ring = (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2
      if (ring === 0 || ring > RINGS) continue
      // The same uneven pattern every time, so it looks like a place and not like a target.
      const uneven = (((q * 7 + r * 13) % 5) + 5) % 5
      all.push({
        x: (q + r / 2) * step * HEX_RATIO,
        y: r * ROW_STEP,
        ring,
        heat: Math.max(0, RING_HEAT[ring]! - uneven * 0.08),
      })
    }
  }
  return all
})()

/** The people around you as a honeycomb, with your own place in the middle. Decorative. */
export function Honeycomb({ seat }: { seat: Seat }) {
  const still = useReducedMotion()
  const arriving = seat !== 'empty'
  const place = useSharedValue(still || !arriving ? 1 : 0)

  useEffect(() => {
    if (still || !arriving) return
    place.set(withDelay(250, withSpring(1, { damping: 11, mass: 1, stiffness: 120 })))
  }, [arriving, place, still])
  const seatStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, place.get()), transform: [{ scale: place.get() }] }))

  return (
    <View aria-hidden style={styles.frame}>
      {[5, 4, 3, 2, 1].map((ring) => (
        <Ring key={ring} ring={ring} still={still} tiles={COMB.filter((tile) => tile.ring === ring)} />
      ))}
      <View style={[StyleSheet.absoluteFill, styles.middle]}>
        <Svg
          height={R * 2 + 8}
          style={styles.seat}
          viewBox={`${-R - 4} ${-R - 4} ${R * 2 + 8} ${R * 2 + 8}`}
          width={R * 2 + 8}
        >
          <Polygon
            fill={colors.paper}
            points={hexPoints(0, 0, R)}
            stroke={colors.ink}
            strokeDasharray={seat === 'empty' ? '6 5' : undefined}
            strokeLinejoin="round"
            strokeWidth={2}
          />
        </Svg>
        {arriving ? (
          <Animated.View style={[styles.seat, seatStyle]}>
            <Occupant seat={seat} />
          </Animated.View>
        ) : null}
      </View>
    </View>
  )
}

function Occupant({ seat }: { seat: Exclude<Seat, 'empty'> }) {
  if (seat === 'explorer' || seat === 'you') {
    return (
      <Svg height={R * 2} viewBox={`${-R} ${-R} ${R * 2} ${R * 2}`} width={R * 2}>
        <Circle cx={0} cy={0} fill={colors.surface} r={11} stroke={colors.ink} strokeWidth={3} />
        <Circle cx={0} cy={0} fill={seat === 'you' ? colors.heat3 : colors.ink} r={5} />
      </Svg>
    )
  }
  return (
    <View style={styles.seat}>
      {seat === 'seeker' ? (
        <Svg
          height={R * 2 + 14}
          style={styles.seat}
          viewBox={`${-R - 7} ${-R - 7} ${R * 2 + 14} ${R * 2 + 14}`}
          width={R * 2 + 14}
        >
          <Polygon
            fill={colors.paper}
            points={hexPoints(0, 0, R + 3)}
            stroke={colors.seekerGold}
            strokeLinejoin="round"
            strokeWidth={4}
          />
        </Svg>
      ) : null}
      <Mark size={R * 2 - 6} />
    </View>
  )
}

/** One ring of tiles. Each ring breathes a little later than the one inside it, like warmth moving outwards. */
function Ring({ ring, tiles, still }: { ring: number; tiles: Tile[]; still: boolean }) {
  const rest = RING_OPACITY[ring]!
  const opacity = useSharedValue(still ? rest : 0)

  useEffect(() => {
    if (still) return
    const ease = { duration: motion.breathing.duration, easing: Easing.inOut(Easing.sin) }
    opacity.set(
      withDelay(
        ring * 110,
        withSequence(
          withTiming(rest, { duration: 500 }),
          withRepeat(withSequence(withTiming(rest * 0.72, ease), withTiming(rest, ease)), -1),
        ),
      ),
    )
    return () => cancelAnimation(opacity)
  }, [opacity, rest, ring, still])

  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }))
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.middle, style]}>
      <Svg height={HEIGHT} viewBox={`${-WIDTH / 2} ${-HEIGHT / 2} ${WIDTH} ${HEIGHT}`} width={WIDTH}>
        {tiles.map(({ x, y, heat }) => (
          <Polygon
            fill={heatColor(heat)}
            key={`${x}:${y}`}
            points={hexPoints(x, y, R - 2)}
            stroke={heatColor(heat)}
            strokeLinejoin="round"
            strokeWidth={4}
          />
        ))}
      </Svg>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  // Runs to both edges of the screen.
  frame: { height: HEIGHT, marginHorizontal: -screenPadding, overflow: 'hidden' },
  middle: { alignItems: 'center', justifyContent: 'center' },
  seat: { alignItems: 'center', justifyContent: 'center', position: 'absolute' },
})
