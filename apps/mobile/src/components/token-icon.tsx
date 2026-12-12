import { Image } from 'expo-image'
import { StyleSheet, Text, View } from 'react-native'
import { colors, radius } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

/** The token's picture, or its first letter until one loads. Decorative: the name is always next to it. */
export function TokenIcon({ mint, label, image, size = 40 }: TokenIconProps) {
  return (
    <View aria-hidden style={[styles.icon, { height: size, width: size }]}>
      <Text allowFontScaling={false} style={styles.letter}>
        {label.slice(0, 1)}
      </Text>
      {image ? <Image recyclingKey={mint} source={image} style={StyleSheet.absoluteFill} transition={150} /> : null}
    </View>
  )
}

interface TokenIconProps {
  mint: string
  label: string
  image: string | null
  size?: number
}

const styles = StyleSheet.create({
  icon: {
    alignItems: 'center',
    backgroundColor: colors.hairline,
    borderRadius: radius.chip,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  letter: { ...typography.headline, color: colors.ink2 },
})
