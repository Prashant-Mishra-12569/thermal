import type { TextStyle } from 'react-native'

/**
 * Names registered by the @expo-google-fonts packages. Each weight is its own family on Android, so never
 * combine these with `fontWeight`. Until the fonts load, Android shows the system font.
 */
export const fonts = {
  display: 'InstrumentSerif_400Regular',
  displayItalic: 'InstrumentSerif_400Regular_Italic',
  regular: 'Geist_400Regular',
  medium: 'Geist_500Medium',
  semibold: 'Geist_600SemiBold',
  mono: 'GeistMono_500Medium',
} as const

export const typography = {
  display: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44 },
  /** Titles on the map sheet and on cards. */
  heading: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34 },
  title: { fontFamily: fonts.semibold, fontSize: 22, lineHeight: 28 },
  headline: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22 },
  /** Short paragraphs under a display title. */
  lead: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 25 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  caption: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
} as const satisfies Record<string, TextStyle>

export type TypographyRole = keyof typeof typography

/** Prices and counts: same size as the text around them, with digits that don't jump. */
export function numeric(role: TypographyRole): TextStyle {
  return { ...typography[role], fontFamily: fonts.mono, fontVariant: ['tabular-nums'] }
}
