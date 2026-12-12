import { BottomSheetScrollView } from '@gorhom/bottom-sheet'
import { useEffect } from 'react'
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import type { HeatCell } from '@/src/api/schemas'
import { Button } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { areaSize, warmth } from '@/src/heat/area'
import { useApp } from '@/src/state/app-store'
import { colors, screenPadding, spacing, touch } from '@/src/theme/tokens'
import { fonts, typography } from '@/src/theme/typography'
import { HeatRidge } from './heat-ridge'
import { WindowPicker } from './window-picker'

export interface AreaViewProps {
  cell: HeatCell
  /** Every hexagon on the map, to compare with. */
  cells: readonly HeatCell[]
  onBack: () => void
  /** Only with a screen reader on, which can't reach the hexagons themselves. */
  onNext?: () => void
}

/** What we know about one hexagon. The server only gives counts for an area, never which tokens. */
export function AreaView({ cell, cells, onBack, onNext }: AreaViewProps) {
  const window = useApp((s) => s.window)
  const warm = warmth(cell, cells)
  const spoken = [
    copy.area.title,
    `${cell.people} ${copy.area.people}`,
    `${cell.buyers ?? copy.area.fewer} ${copy.area.bought[window]}`,
    warm,
  ].join('. ')
  // The sheet changes while the finger is somewhere else, so say what it shows now.
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(spoken)
  }, [cell.id, spoken])
  return (
    <BottomSheetScrollView contentContainerStyle={styles.content}>
      <Pressable
        accessibilityRole="button"
        onPress={onBack}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <Svg aria-hidden height={20} viewBox="0 0 20 20" width={20}>
          <Path d="M12.5 4 L6.5 10 L12.5 16" fill="none" stroke={colors.ink} strokeLinecap="round" strokeWidth="2" />
        </Svg>
        <Text style={styles.backLabel}>{copy.area.back}</Text>
      </Pressable>
      <View>
        <Text accessibilityRole="header" style={styles.title}>
          {copy.area.title}
        </Text>
        <Text style={styles.caption}>{copy.area.subtitle(areaSize(cell.id), window)}</Text>
      </View>
      <HeatRidge cell={cell} cells={cells} />
      <Text style={styles.warmth}>{warm}</Text>
      <View style={styles.counts}>
        <Count label={copy.area.people} value={String(cell.people)} />
        <Count label={copy.area.bought[window]} value={cell.buyers === null ? null : String(cell.buyers)} />
      </View>
      <WindowPicker />
      {onNext && cells.length > 1 ? <Button label={copy.area.next} onPress={onNext} variant="secondary" /> : null}
      <Text style={styles.caption}>{copy.area.groups}</Text>
    </BottomSheetScrollView>
  )
}

/** A big number and what it counts. Null means fewer than three, in words, never as a number. */
function Count({ value, label }: { value: string | null; label: string }) {
  return (
    <View accessibilityLabel={`${value ?? copy.area.fewer} ${label}`} accessible style={styles.count}>
      <Text style={value === null ? styles.fewer : styles.number}>{value ?? copy.area.fewer}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { gap: spacing.md, paddingBottom: spacing.giant, paddingHorizontal: screenPadding },
  back: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: touch.min,
    minWidth: touch.min,
    paddingRight: spacing.md,
  },
  pressed: { opacity: 0.6 },
  backLabel: { ...typography.headline, color: colors.ink, flexShrink: 1 },
  title: { ...typography.title, color: colors.ink },
  caption: { ...typography.caption, color: colors.ink2 },
  warmth: { ...typography.lead, color: colors.ink },
  // Side by side, or below each other when the text is large.
  counts: { columnGap: spacing.xl, flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md },
  count: { flexBasis: 130, flexGrow: 1 },
  number: { color: colors.ink, fontFamily: fonts.mono, fontSize: 28, fontVariant: ['tabular-nums'], lineHeight: 36 },
  fewer: { ...typography.title, color: colors.ink, lineHeight: 36 },
  label: { ...typography.body, color: colors.ink2 },
})
