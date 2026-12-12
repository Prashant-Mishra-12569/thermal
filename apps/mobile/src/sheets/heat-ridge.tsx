import { StyleSheet, View } from 'react-native'
import Svg, { Circle, G, Path } from 'react-native-svg'
import type { HeatCell } from '@/src/api/schemas'
import { byHeat } from '@/src/heat/area'
import { colors, heatColor, heatOpacity } from '@/src/theme/tokens'

const MAX = 8
/** Half the width of a pillar, and half the depth of its tilted top. */
const R = 18
const DEPTH = 8
const GAP = 6
const LOW = 8
const RISE = 66
const HEIGHT = LOW + RISE + DEPTH * 2 + 14

/** The chosen hexagon and a fair spread of the others, coolest to hottest. */
export function ridge(cell: HeatCell, cells: readonly HeatCell[]): HeatCell[] {
  const ranked = byHeat(cells).reverse()
  if (ranked.length <= MAX) return ranked
  const own = ranked.findIndex((c) => c.id === cell.id)
  const last = ranked.length - 1
  const picks = Array.from({ length: MAX }, (_, i) => Math.round((i * last) / (MAX - 1)))
  // The nearest pick makes room for the chosen one.
  picks[Math.round((own * (MAX - 1)) / last)] = own
  return picks.sort((a, b) => a - b).map((i) => ranked[i]!)
}

/**
 * The map's pillars lined up from cool to hot, with this one strong and the others faded, as on the map itself.
 * The sentence below it says the same, so screen readers skip the picture.
 */
export function HeatRidge({ cell, cells }: { cell: HeatCell; cells: readonly HeatCell[] }) {
  const shown = ridge(cell, cells)
  const width = shown.length * (R * 2 + GAP) - GAP + 4
  return (
    <View aria-hidden style={[styles.box, { maxWidth: width }]}>
      <Svg height={HEIGHT} viewBox={`-2 0 ${width} ${HEIGHT}`} width="100%">
        {shown.map((c, i) => (
          <Pillar chosen={c.id === cell.id} h={c.h} key={c.id} x={i * (R * 2 + GAP) + R} />
        ))}
      </Svg>
    </View>
  )
}

function Pillar({ x, h, chosen }: { x: number; h: number; chosen: boolean }) {
  const base = HEIGHT - 12 - DEPTH
  const top = base - LOW - h * RISE
  const half = R / 2
  const body =
    `M${x - R} ${top} L${x - half} ${top - DEPTH} L${x + half} ${top - DEPTH} L${x + R} ${top} ` +
    `V${base} L${x + half} ${base + DEPTH} L${x - half} ${base + DEPTH} L${x - R} ${base} Z`
  const front = `M${x - half} ${top + DEPTH} L${x + half} ${top + DEPTH} V${base + DEPTH} H${x - half} Z`
  const side = `M${x + half} ${top + DEPTH} L${x + R} ${top} V${base} L${x + half} ${base + DEPTH} Z`
  return (
    <>
      <G opacity={chosen ? 1 : heatOpacity.faded}>
        <Path d={body} fill={heatColor(h)} />
        <Path d={front} fill={colors.ink} opacity={0.06} />
        <Path d={side} fill={colors.ink} opacity={0.14} />
      </G>
      <Path
        d={body}
        fill="none"
        // The palest heat would disappear on a white sheet without an outline.
        stroke={chosen ? colors.ink : colors.ink3}
        strokeLinejoin="round"
        strokeWidth={chosen ? 1.8 : 0.6}
      />
      {chosen ? <Circle cx={x} cy={HEIGHT - 2.5} fill={colors.ink} r={2.5} /> : null}
    </>
  )
}

const styles = StyleSheet.create({ box: { alignSelf: 'center', width: '100%' } })
