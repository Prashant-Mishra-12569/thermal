import { Linking, Pressable, StyleSheet, Text } from 'react-native'
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { copy } from '@/src/copy/strings'
import { links } from '@/src/links'
import { colors, elevation, radius, screenPadding, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const HEIGHT = 32

/** Where the numbers on the map come from. Rides on the sheet, across from the location button. */
export function SourceTag({ sheetTop, screenHeight }: { sheetTop: SharedValue<number>; screenHeight: number }) {
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(sheetTop.get(), [screenHeight * 0.2, screenHeight * 0.34], [0, 1], 'clamp'),
    transform: [{ translateY: sheetTop.get() - HEIGHT - spacing.md }],
  }))
  return (
    <Animated.View pointerEvents="box-none" style={[styles.place, style]}>
      <Pressable
        accessibilityRole="link"
        hitSlop={10}
        onPress={() => void Linking.openURL(links.coingecko).catch(() => undefined)}
        style={styles.tag}
      >
        <Text style={styles.label}>{copy.heat.source}</Text>
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  place: { left: screenPadding, position: 'absolute', top: 0 },
  tag: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderRadius: radius.chip,
    height: HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  label: { ...typography.caption, color: colors.ink },
})
