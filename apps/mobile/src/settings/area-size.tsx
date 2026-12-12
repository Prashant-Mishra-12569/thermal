import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Polygon } from 'react-native-svg'
import { copy } from '@/src/copy/strings'
import { colors, radius, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const SIZES = [7, 6] as const
type AreaRes = (typeof SIZES)[number]

export interface AreaSizeProps {
  value: AreaRes
  onPick: (res: AreaRes) => void
  disabled?: boolean
}

/** One hexagon or seven: a city area on the map is made of about seven neighbourhoods. */
export function AreaSize({ value, onPick, disabled = false }: AreaSizeProps) {
  return (
    <View accessibilityLabel={copy.settings.areaSize} accessibilityRole="radiogroup" style={styles.group}>
      <Text accessibilityRole="header" style={styles.title}>
        {copy.settings.areaSize}
      </Text>
      <Text style={styles.body}>{copy.settings.areaSizeBody}</Text>
      {SIZES.map((res) => {
        const { name, body } = copy.settings.areaSizes[res]
        const checked = value === res
        return (
          <Pressable
            accessibilityLabel={`${name}. ${body}`}
            accessibilityRole="radio"
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            key={res}
            onPress={() => {
              if (!checked) onPick(res)
            }}
            style={({ pressed }) => [styles.option, checked && styles.checked, (pressed || disabled) && styles.dim]}
          >
            <Flower lit={res === 6 ? 7 : 1} />
            <View style={styles.words}>
              <Text style={styles.name}>{name}</Text>
              <Text style={styles.body}>{body}</Text>
            </View>
            <Hex filled={checked} />
          </Pressable>
        )
      })}
    </View>
  )
}

const corners = (x: number, y: number, r: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = ((i * 60 - 90) * Math.PI) / 180
    return `${(x + r * Math.cos(a)).toFixed(2)},${(y + r * Math.sin(a)).toFixed(2)}`
  }).join(' ')

/** The middle hexagon and its six neighbours. The first `lit` of them glow. */
function Flower({ lit }: { lit: number }) {
  const around = Array.from({ length: 6 }, (_, i) => {
    const a = (i * 60 * Math.PI) / 180
    return [16.5 * Math.cos(a), 16.5 * Math.sin(a)] as const
  })
  return (
    <Svg aria-hidden height={56} viewBox="-28 -28 56 56" width={56}>
      {[[0, 0] as const, ...around].map(([x, y], i) => {
        const paint = i >= lit ? colors.hairline : i === 0 ? colors.heat3 : colors.heat2
        return (
          <Polygon
            fill={paint}
            key={i}
            points={corners(x, y, 7.6)}
            stroke={paint}
            strokeLinejoin="round"
            strokeWidth={1.6}
          />
        )
      })}
    </Svg>
  )
}

/** The radio button: an empty or a full hexagon. */
function Hex({ filled }: { filled: boolean }) {
  return (
    <Svg aria-hidden height={24} viewBox="-12 -12 24 24" width={24}>
      <Polygon fill="none" points={corners(0, 0, 10)} stroke={colors.ink} strokeLinejoin="round" strokeWidth={1.6} />
      {filled ? <Polygon fill={colors.ink} points={corners(0, 0, 5.5)} /> : null}
    </Svg>
  )
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  title: { ...typography.headline, color: colors.ink },
  body: { ...typography.body, color: colors.ink2 },
  option: {
    alignItems: 'center',
    borderColor: colors.hairline,
    borderRadius: radius.button,
    borderWidth: 2,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: touch.min,
    minWidth: touch.min,
    padding: spacing.md,
  },
  checked: { borderColor: colors.ink },
  dim: { opacity: 0.6 },
  words: { flex: 1, gap: 2 },
  name: { ...typography.headline, color: colors.ink },
})
