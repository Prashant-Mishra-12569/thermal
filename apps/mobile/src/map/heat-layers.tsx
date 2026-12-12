import { Layer } from '@maplibre/maplibre-react-native'
import { useState } from 'react'
import type { HeatCell } from '@/src/api/schemas'
import { byHeat } from '@/src/heat/area'
import { heatOpacity, heatRamp, motion } from '@/src/theme/tokens'
import { useBreath } from './use-breath'
import type { Growth } from './use-growth'

const COLOR = ['interpolate', ['linear'], ['get', 'h'], ...heatRamp.flatMap(({ stop, color }) => [stop, color])]
const ID = ['get', 'id']
// No hexagon has an empty id, so this is never an empty list, which a filter may not be.
const oneOf = (ids: readonly string[]) => ['any', ...['', ...ids].map((id) => ['==', ID, id])]
const noneOf = (ids: readonly string[]) => ['all', ...ids.map((id) => ['!=', ID, id])]

export interface HeatLayersProps {
  /** Filled in by the source around it. */
  source?: string
  cells: readonly HeatCell[]
  selected: string | null
  growth: Growth | null
  /** False until the hexagons have risen, or when they do not need to. */
  grown: boolean
  still: boolean
  /** The map is in front, so the hottest hexagons may breathe. */
  awake: boolean
}

/**
 * The heat, in three layers, because opacity belongs to a whole layer: the chosen hexagon, the three hottest, and
 * the rest. Lower layers show through the ones above, so the chosen one is never hidden behind a pale pillar.
 * While the hexagons rise, short-lived layers stand in for these.
 */
export function HeatLayers({ source, cells, selected, growth, grown, still, awake }: HeatLayersProps) {
  // The last chosen hexagon stays in its own layer, so it can fade back without a jump.
  const [lifted, setLifted] = useState(selected)
  if (selected !== null && selected !== lifted) setLifted(selected)

  const hottest = byHeat(cells)
    .filter((cell) => cell.h > 0)
    .slice(0, motion.breathing.count)
    .map((cell) => cell.id)
  const breath = useBreath(awake && grown && !still && selected === null && hottest.length > 0)

  const { rest, max, faded } = heatOpacity
  const normal = selected === null ? rest : faded
  const pulse = normal + (breath ?? 0)
  // A pulse is already made of small steps. And after rising, these layers take over at once.
  const fade = still || breath !== null || lifted === null ? 0 : motion.hexFade

  const steady = (opacity: number) =>
    ({
      'fill-extrusion-color': COLOR,
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-opacity': grown ? opacity : 0,
      'fill-extrusion-opacity-transition': { duration: fade, delay: 0 },
    }) as never
  const liftedOpacity = selected !== null ? max : hottest.includes(lifted ?? '') ? pulse : rest

  return (
    <>
      <Layer
        filter={['==', ID, lifted ?? ''] as never}
        id="heat-chosen"
        paint={steady(liftedOpacity)}
        source={source}
        type="fill-extrusion"
      />
      <Layer
        filter={['all', oneOf(hottest), noneOf([lifted ?? ''])] as never}
        id="heat-hottest"
        paint={steady(pulse)}
        source={source}
        type="fill-extrusion"
      />
      <Layer
        filter={noneOf([...hottest, lifted ?? '']) as never}
        id="heat-rest"
        paint={steady(normal)}
        source={source}
        type="fill-extrusion"
      />
      {growth?.groups.map((group) => (
        <Layer
          filter={oneOf(group.cells) as never}
          id={`heat-rise-${group.id}`}
          key={group.id}
          paint={
            {
              'fill-extrusion-color': COLOR,
              'fill-extrusion-height': growth.rising ? group.height : 0,
              'fill-extrusion-height-transition': { duration: motion.hexGrow.duration, delay: group.delay },
              'fill-extrusion-opacity': growth.rising ? rest : 0,
              'fill-extrusion-opacity-transition': { duration: motion.hexFade, delay: group.delay },
            } as never
          }
          source={source}
          type="fill-extrusion"
        />
      ))}
    </>
  )
}
