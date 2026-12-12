import { useEffect } from 'react'
import { StyleSheet, View, type DimensionValue } from 'react-native'
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { copy } from '@/src/copy/strings'
import { colors, motion, radius, spacing, touch } from '@/src/theme/tokens'

export interface SkeletonProps {
  width?: DimensionValue
  height?: number
  borderRadius?: number
}

/** One soft placeholder block. Holds still when the phone asks for less motion. */
export function Skeleton({ width = '100%', height = spacing.lg, borderRadius = spacing.sm }: SkeletonProps) {
  const still = useReducedMotion()
  const opacity = useSharedValue(1)

  useEffect(() => {
    if (still) return
    opacity.set(withRepeat(withTiming(0.45, { duration: motion.shimmer }), -1, true))
    return () => cancelAnimation(opacity)
  }, [opacity, still])

  const animated = useAnimatedStyle(() => ({ opacity: opacity.get() }))
  return <Animated.View aria-hidden style={[styles.block, { borderRadius, height, width }, animated]} />
}

/** A list that is still loading. Read aloud once, as "Loading". */
export function SkeletonRows({ count = 3, label = copy.common.loading }: { count?: number; label?: string }) {
  return (
    <View accessible accessibilityLabel={label} accessibilityRole="progressbar" accessibilityState={{ busy: true }}>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={styles.row}>
          <Skeleton borderRadius={radius.chip} height={spacing.huge} width={spacing.huge} />
          <View style={styles.lines}>
            <Skeleton width="45%" />
            <Skeleton height={spacing.md} width="70%" />
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  block: { backgroundColor: colors.hairline },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: touch.min,
    paddingVertical: spacing.md,
  },
  lines: { flex: 1, gap: spacing.sm },
})
