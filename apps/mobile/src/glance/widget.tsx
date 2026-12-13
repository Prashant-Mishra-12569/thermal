import { formatPct } from '@thermal/shared/format'
import { FlexWidget, OverlapWidget, SvgWidget, TextWidget } from 'react-native-android-widget'
import { copy } from '@/src/copy/strings'
import { colors } from '@/src/theme/tokens'
import { drawEmber } from './ember'
import { CORNER, drawField, headerOf, LOOKS, placeBlooms, type Bloom, type Look } from './field'
import { COUNT, drawFlow, EDGE, planFlow, type FlowPlan, type FlowRow } from './flow'
import type { Glance, GlanceRow } from './glance'

/** Names in app.json. They can never change: widgets on people's home screens are found by them. */
export const WIDGET_NAME = 'HotNearYou'
export const COINS_WIDGET = 'MyCoins'
export const HOTTEST_WIDGET = 'HottestCoin'
export const WIDGETS = [HOTTEST_WIDGET, WIDGET_NAME, COINS_WIDGET] as const
export type WidgetName = (typeof WIDGETS)[number]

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

/*
 * Android draws these from a description, not with React Native, so the functions are called directly and may not
 * use hooks, not even the ones the compiler adds.
 */

const DRAWN = { [HOTTEST_WIDGET]: HottestWidget, [WIDGET_NAME]: HeatWidget, [COINS_WIDGET]: FlowWidget }

/** The same picture for a light and a dark phone. Android picks one. */
export function glanceWidget(name: string, props: Omit<GlanceWidgetProps, 'look'>) {
  'use no memo'
  const Widget = DRAWN[name as WidgetName] ?? HeatWidget
  return { light: <Widget {...props} look="light" />, dark: <Widget {...props} look="dark" /> }
}

/** The three hottest tokens as hexagons, as large and as warm as their number of buyers. */
export function HeatWidget({ glance, width, height, look }: GlanceWidgetProps) {
  'use no memo'
  const rows = glance?.rows ?? []
  const blooms = placeBlooms(
    width,
    height,
    rows.map((r) => r.heat),
  )
  return (
    <OverlapWidget
      accessibilityLabel={rows.length ? `${glance?.title}: ${rows.map((r) => r.symbol).join(', ')}` : copy.widget.name}
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'thermal://map' }}
      style={{
        backgroundColor: LOOKS[look].ground,
        borderRadius: CORNER,
        height: 'match_parent',
        width: 'match_parent',
      }}
    >
      <SvgWidget style={{ height, width }} svg={drawField(width, height, blooms, look)} />
      <Header glance={glance} height={height} look={look} name={copy.widget.name} />
      {blooms.map((bloom, i) => (
        <Token bloom={bloom} key={rows[i]!.mint} row={rows[i]!} />
      ))}
    </OverlapWidget>
  )
}

/** The words on one hexagon. Always dark: every colour of the heat ramp is made for that. */
function Token({ bloom: { x, y, r }, row: { mint, symbol, buyers, change24h } }: { bloom: Bloom; row: GlanceRow }) {
  'use no memo'
  const size = r * 2
  const words = buyers === null ? (change24h === null ? '' : formatPct(change24h, { signed: true })) : `${buyers}`
  // Long names get smaller, so they stay inside the hexagon.
  const name = Math.round(Math.min(r * 0.34, (r * 2) / symbol.length))
  return (
    <FlexWidget
      accessibilityLabel={[symbol, buyers === null ? words : copy.heat.buyers(buyers)].filter(Boolean).join(', ')}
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
      {words === '' ? null : (
        <TextWidget
          allowFontScaling={false}
          maxLines={1}
          style={{
            color: colors.ink,
            fontFamily: SERIF,
            fontSize: Math.round(buyers === null ? r * 0.46 : r * 0.82),
            marginTop: -Math.round(r * 0.12),
          }}
          text={words}
        />
      )}
      <TextWidget
        allowFontScaling={false}
        maxLines={1}
        style={{
          color: colors.ink,
          fontFamily: BOLD,
          fontSize: Math.max(10, name),
          marginTop: -Math.round(r * 0.1),
        }}
        text={symbol}
        truncate="END"
      />
    </FlexWidget>
  )
}

/** One coin and one large number. Behind it a place for every person asked, with the buyers lit. */
export function HottestWidget({ glance, width, height }: GlanceWidgetProps) {
  'use no memo'
  const top = glance?.rows[0]
  const people = glance?.asked ?? 0
  const change = top?.change24h == null ? '' : formatPct(top.change24h, { signed: true })
  const large = !top ? '' : top.buyers === null ? change : `${top.buyers}`
  const low = height < 130
  const pad = low ? 11 : 15
  const number = Math.round(Math.min(height * (low ? 0.36 : 0.5), (width * 0.95) / Math.max(1.6, large.length * 0.5)))
  return (
    <OverlapWidget
      accessibilityLabel={top ? `${top.symbol}, ${large} ${glance!.who}` : copy.widget.hottest}
      clickAction="OPEN_URI"
      clickActionData={{ uri: top ? `thermal://token/${top.mint}` : 'thermal://map' }}
      style={{ backgroundColor: colors.heat3, borderRadius: CORNER, height: 'match_parent', width: 'match_parent' }}
    >
      <SvgWidget style={{ height, width }} svg={drawEmber(width, height, top?.buyers ?? null, people)} />
      {/* Three layers, so a tall font can never push the source of the numbers out of the widget. */}
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', padding: pad, width }}>
        <TextWidget
          allowFontScaling={false}
          maxLines={1}
          style={{ color: colors.ink, fontFamily: BOLD, fontSize: low ? 15 : 18 }}
          text={top?.symbol ?? copy.widget.hottest}
          truncate="END"
        />
        <TextWidget
          allowFontScaling={false}
          maxLines={1}
          style={{ color: colors.ink, fontFamily: SANS, fontSize: low ? 10 : 12, marginTop: 3 }}
          text={top?.buyers == null ? '' : change}
        />
      </FlexWidget>
      <FlexWidget
        style={{
          flexDirection: 'column',
          height,
          justifyContent: 'center',
          paddingBottom: low ? 10 : 14,
          paddingLeft: pad,
          width,
        }}
      >
        <TextWidget
          allowFontScaling={false}
          maxLines={1}
          style={{ color: colors.ink, fontFamily: SERIF, fontSize: number }}
          text={large}
        />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'column', height, justifyContent: 'flex-end', padding: pad, width }}>
        <TextWidget
          allowFontScaling={false}
          maxLines={2}
          style={{ color: colors.ink, fontFamily: BOLD, fontSize: low ? 9 : 12 }}
          text={glance?.who ?? ''}
          truncate="END"
        />
        <TextWidget
          allowFontScaling={false}
          maxLines={1}
          style={{ color: colors.ink, fontFamily: SANS, fontSize: low ? 8 : 9, marginTop: low ? 0 : 2 }}
          text={[copy.widget.source, low ? '' : clock(glance)].filter(Boolean).join(' · ')}
        />
      </FlexWidget>
    </OverlapWidget>
  )
}

/** Everyone who left a coin today and everyone who came in, one hexagon each. */
export function FlowWidget({ glance, width, height, look }: GlanceWidgetProps) {
  'use no memo'
  // A low widget has room for two.
  const rows = (glance?.rows ?? []).slice(0, height < 135 ? 2 : 3)
  const flows = rows.map((r) => r.flow ?? { came: null, left: null, over: 'day' as const })
  const plan = planFlow(width, height, flows)
  return (
    <OverlapWidget
      accessibilityLabel={rows.length ? `${glance?.title}: ${rows.map((r) => r.symbol).join(', ')}` : copy.widget.coins}
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'thermal://coins' }}
      style={{
        backgroundColor: LOOKS[look].ground,
        borderRadius: CORNER,
        height: 'match_parent',
        width: 'match_parent',
      }}
    >
      <SvgWidget style={{ height, width }} svg={drawFlow(width, height, plan, look)} />
      <Header glance={glance} height={height} look={look} name={copy.widget.coins} />
      {rows.map((row, i) => (
        <FlowLine
          key={row.mint}
          look={look}
          row={row}
          name={plan.name}
          narrow={plan.narrow}
          width={width}
          {...plan.rows[i]!}
        />
      ))}
    </OverlapWidget>
  )
}

function FlowLine(props: { row: GlanceRow; look: Look; width: number } & FlowRow & Pick<FlowPlan, 'name' | 'narrow'>) {
  'use no memo'
  const { row, look, width, y, height, from, to, name, narrow } = props
  const { words, quiet } = LOOKS[look]
  const start = EDGE + name
  const { came = null, left = null, over = 'day' } = row.flow ?? {}
  const change = row.change24h === null ? '' : formatPct(row.change24h, { signed: true })
  const [gone, here] = over === 'day' ? [copy.widget.sold, copy.widget.bought] : [copy.widget.gone, copy.widget.holds]
  const said = [came ? `${came} ${here}` : '', left ? `${left} ${gone}` : ''].filter(Boolean).join(', ')
  return (
    <FlexWidget
      accessibilityLabel={`${row.symbol}, ${said || copy.widget.quiet}`}
      clickAction="OPEN_URI"
      clickActionData={{ uri: `thermal://token/${row.mint}` }}
      style={{
        alignItems: 'center',
        flexDirection: 'row',
        height: Math.round(height),
        marginTop: Math.round(y - height / 2),
        paddingLeft: EDGE,
        width,
      }}
    >
      <FlexWidget style={{ flexDirection: 'column', width: name }}>
        <TextWidget
          allowFontScaling={false}
          maxLines={1}
          style={{ color: words, fontFamily: BOLD, fontSize: narrow || row.symbol.length > 6 ? 13 : 17 }}
          text={row.symbol}
          truncate="END"
        />
        <TextWidget
          allowFontScaling={false}
          maxLines={1}
          style={{ color: quiet, fontFamily: SANS, fontSize: 10 }}
          text={change}
        />
      </FlexWidget>
      {narrow ? null : <FlexWidget style={{ height: 1, width: Math.max(0, Math.round(from - COUNT - start)) }} />}
      {narrow ? null : <Count align="right" low={height < 56} color={quiet} number={left} word={gone} words={quiet} />}
      <FlexWidget style={{ height: 1, width: Math.round(to - (narrow ? start : Math.max(from, COUNT + start))) }} />
      <Count align="left" low={height < 56} color={words} number={came} word={here} words={quiet} />
    </FlexWidget>
  )
}

function Count(props: {
  number: number | null
  word: string
  align: 'left' | 'right'
  low: boolean
  color: (typeof LOOKS)[Look]['words' | 'quiet']
  words: (typeof LOOKS)[Look]['quiet']
}) {
  'use no memo'
  const { number, word, align, color, words, low } = props
  return (
    <FlexWidget
      style={{ alignItems: align === 'left' ? 'flex-start' : 'flex-end', flexDirection: 'column', width: COUNT }}
    >
      <TextWidget
        allowFontScaling={false}
        maxLines={1}
        style={{ color, fontFamily: SERIF, fontSize: low ? 20 : 27 }}
        text={number ? `${number}` : ''}
      />
      <TextWidget
        allowFontScaling={false}
        maxLines={1}
        style={{ color: words, fontFamily: SANS, fontSize: 9, marginTop: low ? -6 : -5 }}
        text={number ? word : ''}
      />
    </FlexWidget>
  )
}

function Header({ glance, height, look, name }: { glance: Glance | null; height: number; look: Look; name: string }) {
  'use no memo'
  const { words, quiet } = LOOKS[look]
  const header = headerOf(height)
  return (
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
        text={glance?.title ?? name}
        truncate="END"
      />
      <TextWidget
        maxLines={2}
        style={{ color: quiet, fontFamily: SANS, fontSize: 9, textAlign: 'right' }}
        text={source(glance)}
      />
    </FlexWidget>
  )
}

const clock = (glance: Glance | null) =>
  glance ? new Date(glance.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''

/** Where the numbers come from, whose buys they are, and how old. */
function source(glance: Glance | null): string {
  if (!glance) return copy.widget.source
  return `${copy.widget.source}\n${[glance.note, clock(glance)].filter(Boolean).join(' · ')}`
}
