import { FlexWidget, OverlapWidget, SvgWidget, TextWidget } from 'react-native-android-widget'
import { formatPct } from '@thermal/shared/format'
import { copy } from '@/src/copy/strings'
import { hexPoints } from '@/src/theme/hex-shape'
import { colors, heatColor } from '@/src/theme/tokens'
import type { Glance, GlanceRow } from './glance'

export const WIDGET_NAME = 'HotNearYou'

/** File names of the fonts in app.json, without the ending. */
const SERIF = 'InstrumentSerif_400Regular'
const SANS = 'Geist_500Medium'
const BOLD = 'Geist_600SemiBold'

const HEADER = 44
const ROW = 40
const HEX = 34

export interface GlanceWidgetProps {
  /** Null before the first answer, or when there is none. */
  glance: Glance | null
  /** In dp. Fewer rows when the widget is low. */
  height: number
}

/**
 * The three hottest tokens on the home screen. Android draws this from a description, not with React Native, so
 * these functions are called directly and may not use hooks, not even the ones the compiler adds.
 */
export function GlanceWidget({ glance, height }: GlanceWidgetProps) {
  'use no memo'
  const fits = Math.max(1, Math.floor((height - HEADER - 20) / ROW))
  const rows = glance?.rows.slice(0, fits) ?? []
  return (
    <FlexWidget
      accessibilityLabel={glance ? `${glance.title}: ${rows.map((r) => r.symbol).join(', ')}` : copy.widget.name}
      clickAction="OPEN_APP"
      style={{
        backgroundColor: colors.paper,
        borderRadius: 24,
        flexDirection: 'column',
        height: 'match_parent',
        paddingHorizontal: 14,
        paddingVertical: 10,
        width: 'match_parent',
      }}
    >
      <FlexWidget
        style={{
          alignItems: 'center',
          flexDirection: 'row',
          height: HEADER - 6,
          justifyContent: 'space-between',
          width: 'match_parent',
        }}
      >
        <TextWidget
          maxLines={1}
          style={{ color: colors.ink, fontFamily: SERIF, fontSize: 21 }}
          text={glance?.title ?? copy.widget.name}
          truncate="END"
        />
        <SvgWidget style={{ height: 22, width: 22 }} svg={MARK} />
      </FlexWidget>
      {rows.length ? (
        rows.map((row) => <Row key={row.mint} row={row} />)
      ) : (
        <TextWidget style={{ color: colors.ink2, fontFamily: SANS, fontSize: 13 }} text={copy.widget.empty} />
      )}
      <FlexWidget style={{ flex: 1, justifyContent: 'flex-end', width: 'match_parent' }}>
        <TextWidget
          maxLines={1}
          style={{ color: colors.ink2, fontFamily: SANS, fontSize: 10 }}
          text={footer(glance)}
          truncate="END"
        />
      </FlexWidget>
    </FlexWidget>
  )
}

function Row({ row }: { row: GlanceRow }) {
  'use no memo'
  const { mint, symbol, buyers, change24h, heat } = row
  return (
    <FlexWidget
      accessibilityLabel={buyers === null ? symbol : `${symbol}, ${copy.heat.buyers(buyers)}`}
      clickAction="OPEN_URI"
      clickActionData={{ uri: `thermal://token/${mint}` }}
      style={{ alignItems: 'center', flexDirection: 'row', height: ROW, width: 'match_parent' }}
    >
      <OverlapWidget style={{ height: HEX, width: HEX }}>
        <SvgWidget style={{ height: HEX, width: HEX }} svg={hexagon(heatColor(heat))} />
        <FlexWidget style={{ alignItems: 'center', height: HEX, justifyContent: 'center', width: HEX }}>
          <TextWidget
            style={{ color: colors.ink, fontFamily: BOLD, fontSize: 13 }}
            text={buyers === null ? symbol.slice(0, 1) : String(buyers)}
          />
        </FlexWidget>
      </OverlapWidget>
      <FlexWidget style={{ flex: 1, paddingLeft: 10 }}>
        <TextWidget
          maxLines={1}
          style={{ color: colors.ink, fontFamily: BOLD, fontSize: 16 }}
          text={symbol}
          truncate="END"
        />
      </FlexWidget>
      <TextWidget
        style={{ color: colors.ink2, fontFamily: SANS, fontSize: 13 }}
        text={change24h === null ? '' : formatPct(change24h, { signed: true })}
      />
    </FlexWidget>
  )
}

/** Says whose buys these are and where the numbers come from. */
function footer(glance: Glance | null): string {
  if (!glance) return copy.widget.source
  const time = new Date(glance.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return [glance.note, copy.widget.source, time].filter(Boolean).join(' · ')
}

const hexagon = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><polygon points="${hexPoints(20, 20, 17)}" fill="${color}" stroke="${color}" stroke-width="5" stroke-linejoin="round"/></svg>`

const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><polygon points="${hexPoints(20, 20, 16)}" fill="${colors.heat3}" stroke="${colors.heat4}" stroke-width="5" stroke-linejoin="round"/><circle cx="20" cy="20" r="4.5" fill="${colors.surface}"/></svg>`
