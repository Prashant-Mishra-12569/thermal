import { StyleSheet, Text, View } from 'react-native'
import { colors, radius } from '@/src/theme/tokens'
import { fonts } from '@/src/theme/typography'

export type Tone = 'safe' | 'caution' | 'risk' | 'info'

const TONES: Record<Tone, { glyph: string; fill: string; color: string }> = {
  safe: { glyph: '✓', fill: colors.safe, color: colors.ink },
  caution: { glyph: '!', fill: colors.caution, color: colors.ink },
  risk: { glyph: '✕', fill: colors.risk, color: colors.surface },
  info: { glyph: 'i', fill: colors.ink2, color: colors.surface },
}

/** Small round icon. Always sits next to words, so screen readers skip it and it keeps its size. */
export function ToneIcon({ tone }: { tone: Tone }) {
  const { glyph, fill, color } = TONES[tone]
  return (
    <View aria-hidden style={[styles.badge, { backgroundColor: fill }]}>
      <Text allowFontScaling={false} style={[styles.glyph, { color }]}>
        {glyph}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', borderRadius: radius.chip, height: 18, justifyContent: 'center', width: 18 },
  glyph: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14 },
})
