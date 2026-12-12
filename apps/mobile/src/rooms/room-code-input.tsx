import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import Svg, { Polygon } from 'react-native-svg'
import { copy } from '@/src/copy/strings'
import { HEX_RATIO, hexPoints } from '@/src/theme/hex-shape'
import { colors, heatRamp } from '@/src/theme/tokens'
import { fonts } from '@/src/theme/typography'
import { cleanRoomCode, CODE_LENGTH, readRoomCode } from './code'

const H = 62
const W = H * HEX_RATIO

export interface RoomCodeInputProps {
  value: string
  onChange: (code: string) => void
  /** All six are there. */
  onComplete: (code: string) => void
}

/** Six hexagons that warm up one by one. One text field lies over them, so pasting a code or a link works too. */
export function RoomCodeInput({ value, onChange, onComplete }: RoomCodeInputProps) {
  const [focused, setFocused] = useState(false)
  const type = (text: string) => {
    const code = readRoomCode(text) ?? cleanRoomCode(text)
    onChange(code)
    if (code.length === CODE_LENGTH && code !== value) onComplete(code)
  }
  return (
    <View style={styles.field}>
      <View aria-hidden importantForAccessibility="no-hide-descendants" style={styles.cells}>
        {Array.from({ length: CODE_LENGTH }, (_, i) => {
          const letter = value[i]
          const next = focused && i === value.length
          const warm = heatRamp[i]!.color
          return (
            <View key={i} style={styles.cell}>
              <Svg height={H} style={StyleSheet.absoluteFill} viewBox={`0 0 ${W} ${H}`} width={W}>
                <Polygon
                  fill={letter ? warm : colors.surface}
                  points={hexPoints(W / 2, H / 2, H / 2 - 4)}
                  stroke={letter ? warm : next ? colors.ink : colors.hairline}
                  strokeLinejoin="round"
                  strokeWidth={letter ? 5 : next ? 2.5 : 2}
                />
              </Svg>
              <Text allowFontScaling={false} style={styles.letter}>
                {letter ?? ''}
              </Text>
            </View>
          )
        })}
      </View>
      <TextInput
        accessibilityLabel={copy.rooms.codeLabel}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect={false}
        caretHidden
        // Long enough to paste a whole link.
        maxLength={80}
        onBlur={() => setFocused(false)}
        onChangeText={type}
        onFocus={() => setFocused(true)}
        returnKeyType="go"
        style={styles.input}
        value={value}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  field: { height: H, justifyContent: 'center' },
  cells: { flexDirection: 'row', justifyContent: 'space-between' },
  cell: { alignItems: 'center', height: H, justifyContent: 'center', width: W },
  letter: { color: colors.ink, fontFamily: fonts.mono, fontSize: 24 },
  // Nearly see-through, not hidden: it still takes touches, pasting and the screen reader. A word the keyboard is
  // still working on ignores the text colour, so that alone is not enough.
  input: {
    color: 'transparent',
    fontSize: 1,
    height: H,
    left: 0,
    opacity: 0.02,
    position: 'absolute',
    right: 0,
    top: 0,
  },
})
