import { FlexWidget, OverlapWidget, SvgWidget, TextWidget } from 'react-native-android-widget'
import { copy } from '@/src/copy/strings'
import { colors } from '@/src/theme/tokens'
import { CORNER, drawField, headerOf, LOOKS, placeBlooms, type Bloom, type Look } from './field'
import type { Glance, GlanceRow } from './glance'

export const WIDGET_NAME = 'HotNearYou'
export const COINS_WIDGET = 'MyCoins'

/** File names of the fonts in app.json, without the ending. */
const SERIF = 'InstrumentSerif_400Regular'
const SANS = 'Geist_500Medium'
const BOLD = 'Geist_600SemiBold'

export interface GlanceWidgetProps {
  /** Null before the first answer. */
  glance: Glance | null
  /** In dp. */
  width: number
  height: number
  look: Look
}

/** The same picture for a light and a dark phone. Android picks one. */
export const glanceWidget = (props: Omit<GlanceWidgetProps, 'look'>) => ({
  light: <GlanceWidget {...props} look="light" />,
  dark: <GlanceWidget {...props} look="dark" />,
})

/**
 * A thermal picture for the home screen: the three hottest tokens as hexagons, as large and as warm as their number
 * of buyers. Android draws this from a description, not with React Native, so these functions are called directly
 * and may not use hooks, not even the ones the compiler adds.
 */
export function GlanceWidget({ glance, width, height, look }: GlanceWidgetProps) {
  'use no memo'
  const { ground, words, quiet } = LOOKS[look]
  const rows = glance?.rows ?? []
  const blooms = placeBlooms(
    width,
    height,
    rows.map((r) => r.heat),
  ).map((bloom, i) => ({ ...bloom, heat: rows[i]!.warmth ?? bloom.heat }))
  const header = headerOf(height)
  return (
    <OverlapWidget
      accessibilityLabel={rows.length ? `${glance?.title}: ${rows.map((r) => r.symbol).join(', ')}` : copy.widget.name}
      clickAction="OPEN_URI"
      clickActionData={{ uri: rows.some((r) => r.warmth !== undefined) ? 'thermal://coins' : 'thermal://map' }}
      style={{ backgroundColor: ground, borderRadius: CORNER, height: 'match_parent', width: 'match_parent' }}
    >
      <SvgWidget style={{ height, width }} svg={drawField(width, height, blooms, look)} />
      <FlexWidget
        style={{
          alignItems: 'center',
          flexDirection: 'row',
          height: header,
          justifyContent: 'space-between',
          paddingHorizontal: 16,
          width: 'match_parent',
        }}
      >
        <TextWidget
          maxLines={1}
          style={{ color: words, fontFamily: SERIF, fontSize: header > 30 ? 21 : 16 }}
          text={glance?.title ?? copy.widget.name}
          truncate="END"
        />
        <TextWidget
          maxLines={2}
          style={{ color: quiet, fontFamily: SANS, fontSize: 9, textAlign: 'right' }}
          text={source(glance)}
        />
      </FlexWidget>
      {blooms.map((bloom, i) => (
        <Token bloom={bloom} key={rows[i]!.mint} row={rows[i]!} />
      ))}
    </OverlapWidget>
  )
}

/** The words on one hexagon. Always dark: every colour of the heat ramp is made for that. */
function Token({ bloom: { x, y, r }, row: { mint, symbol, buyers, line } }: { bloom: Bloom; row: GlanceRow }) {
  'use no memo'
  const size = r * 2
  const words = line ?? (buyers === null ? '' : copy.heat.buyers(buyers))
  return (
    <FlexWidget
      accessibilityLabel={[symbol, words].filter(Boolean).join(', ')}
      clickAction="OPEN_URI"
      clickActionData={{ uri: `thermal://token/${mint}` }}
      style={{
        alignItems: 'center',
        flexDirection: 'column',
        height: size,
        justifyContent: 'center',
        marginLeft: Math.round(x - r),
        marginTop: Math.round(y - r),
        width: size,
      }}
    >
      <TextWidget
        // Long names get smaller, so they stay inside the hexagon.
        allowFontScaling={false}
        maxLines={1}
        style={{
          color: colors.ink,
          fontFamily: BOLD,
          fontSize: Math.round(Math.min(r * 0.46, (r * 2.2) / symbol.length)),
        }}
        text={symbol}
        truncate="END"
      />
      {words === '' ? null : (
        <TextWidget
          allowFontScaling={false}
          maxLines={1}
          style={{ color: colors.ink, fontFamily: SANS, fontSize: Math.round(Math.max(9, r * 0.22)) }}
          text={words}
        />
      )}
    </FlexWidget>
  )
}

/** Where the numbers come from, whose buys they are, and how old. */
function source(glance: Glance | null): string {
  if (!glance) return copy.widget.source
  const time = new Date(glance.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return `${copy.widget.source}\n${[glance.note, time].filter(Boolean).join(' · ')}`
}
