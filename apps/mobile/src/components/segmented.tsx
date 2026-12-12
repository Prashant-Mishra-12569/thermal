import * as Haptics from 'expo-haptics'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated'
import { colors, motion, radius, spacing, touch, withAlpha } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export interface SegmentedOption<T extends string | number> {
  value: T
  label: string
  /** When the visible text is too short to make sense aloud, like "24h". */
  accessibilityLabel?: string
}

export interface SegmentedProps<T extends string | number> {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
  /** Every option as wide as the others, filling the row. */
  even?: boolean
  style?: StyleProp<ViewStyle>
}

const INSET = 4

/** A switch with more than two positions. The thumb slides to what was picked. */
export function Segmented<T extends string | number>(props: SegmentedProps<T>) {
  const { options, value, onChange, disabled = false, even = false, style } = props
  const still = useReducedMotion()
  const [places, setPlaces] = useState<Partial<Record<string, { x: number; width: number }>>>({})
  const place = places[String(value)]
  const x = useSharedValue(0)
  const width = useSharedValue(0)

  useEffect(() => {
    if (!place) return
    // The first time it is simply there.
    if (still || width.get() === 0) {
      x.set(place.x)
      width.set(place.width)
    } else {
      x.set(withSpring(place.x, motion.spring))
      width.set(withSpring(place.width, motion.spring))
    }
  }, [place, still, width, x])

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }], width: width.get() }))

  return (
    <View style={[styles.track, disabled && styles.disabled, style]}>
      <Animated.View aria-hidden style={[styles.thumb, thumb]} />
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityRole="button"
            accessibilityState={{ disabled, selected }}
            disabled={disabled}
            // The track is lower than a comfortable target, so the touch area reaches past it.
            hitSlop={{ bottom: (touch.min - touch.chip) / 2, top: (touch.min - touch.chip) / 2 }}
            key={option.value}
            onLayout={({ nativeEvent: { layout } }) =>
              setPlaces((now) => ({ ...now, [String(option.value)]: { width: layout.width, x: layout.x } }))
            }
            onPress={() => {
              if (selected) return
              // Some phones have no vibration motor. That is fine.
              Haptics.selectionAsync().catch(() => undefined)
              onChange(option.value)
            }}
            style={[styles.option, even && styles.even]}
          >
            <Text numberOfLines={1} style={[styles.label, selected && styles.selected]}>
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  track: {
    backgroundColor: withAlpha('ink', 0.06),
    borderRadius: radius.chip,
    flexDirection: 'row',
    flexShrink: 1,
    padding: INSET,
  },
  thumb: {
    backgroundColor: colors.ink,
    borderRadius: radius.chip,
    bottom: INSET,
    left: 0,
    position: 'absolute',
    top: INSET,
  },
  option: {
    alignItems: 'center',
    flexShrink: 1,
    justifyContent: 'center',
    minHeight: touch.chip,
    minWidth: 40,
    paddingHorizontal: spacing.md,
  },
  even: { flex: 1, paddingHorizontal: spacing.xs },
  disabled: { opacity: 0.4 },
  label: { ...typography.body, color: colors.ink },
  selected: { color: colors.paper },
})
