import * as Haptics from 'expo-haptics'
import { Pressable, StyleSheet } from 'react-native'
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'
import { colors, elevation, radius, screenPadding, spacing, touch } from '@/src/theme/tokens'

export interface LocateButtonProps {
  label: string
  onPress: () => void
  /** The map already looks at the place this leads to. */
  there: boolean
  /** Distance from the top of the screen to the top of the sheet. The button rides on it. */
  sheetTop: SharedValue<number>
  screenHeight: number
}

/** Back to my area, however far the map was moved or zoomed. */
export function LocateButton({ label, onPress, there, sheetTop, screenHeight }: LocateButtonProps) {
  const style = useAnimatedStyle(() => ({
    // Gone before it reaches the top bar, when the sheet covers the map.
    opacity: interpolate(sheetTop.get(), [screenHeight * 0.2, screenHeight * 0.34], [0, 1], 'clamp'),
    transform: [{ translateY: sheetTop.get() - touch.min - spacing.md }],
  }))
  const color = there ? colors.heat3 : colors.ink
  return (
    <Animated.View pointerEvents="box-none" style={[styles.place, style]}>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        onPress={() => {
          Haptics.selectionAsync().catch(() => undefined)
          onPress()
        }}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <Svg aria-hidden height={24} viewBox="0 0 24 24" width={24}>
          <Circle cx={12} cy={12} fill="none" r={6.5} stroke={color} strokeWidth={1.9} />
          <Circle cx={12} cy={12} fill={color} r={there ? 3.4 : 2} />
          <Path
            d="M12 2.2 V5.5 M12 18.5 V21.8 M2.2 12 H5.5 M18.5 12 H21.8"
            stroke={color}
            strokeLinecap="round"
            strokeWidth={1.9}
          />
        </Svg>
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  place: { position: 'absolute', right: screenPadding, top: 0 },
  button: {
    ...elevation.card,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.chip,
    height: touch.min,
    justifyContent: 'center',
    width: touch.min,
  },
  pressed: { opacity: 0.7 },
})
