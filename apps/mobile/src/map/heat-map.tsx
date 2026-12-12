import { Camera, GeoJSONSource, Layer, Map, type CameraRef } from '@maplibre/maplibre-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import type { HeatCell } from '@/src/api/schemas'
import { colors, heatRamp, motion } from '@/src/theme/tokens'
import { cellCenter, toFeatures } from './hexes'

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
/** Wide enough to show people spread across a city, not only one neighbourhood. */
export const HOME_ZOOM = 9.5
const WORLD_ZOOM = 2

const heatColor = ['interpolate', ['linear'], ['get', 'h'], ...heatRamp.flatMap(({ stop, color }) => [stop, color])]

export interface HeatMapProps {
  /** H3 cell the map looks at. Null shows the world. */
  cell: string | null
  /** Show the dot only for the user's own rough area. */
  showYou: boolean
  cells: readonly HeatCell[]
  /** Space the bottom sheet covers when it is low, and when it is half open. */
  sheetPeek: number
  sheetHalf: number
  onZoom: (zoom: number) => void
}

export function HeatMap({ cell, showYou, cells, sheetPeek, sheetHalf, onZoom }: HeatMapProps) {
  const camera = useRef<CameraRef>(null)
  const reduceMotion = useReducedMotion()
  // A move asked for before the map has loaded is lost.
  const [loaded, setLoaded] = useState(false)
  const hexes = useMemo(() => toFeatures(cells), [cells])
  const center = useMemo(() => (cell ? cellCenter(cell) : null), [cell])
  const you = useMemo(
    () => ({
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'Point' as const, coordinates: center ?? [0, 0] },
    }),
    [center],
  )

  useEffect(() => {
    if (!loaded) return
    // Centres on the part of the map above the sheet.
    const padding = { top: 0, right: 0, bottom: sheetHalf, left: 0 }
    const stop = center
      ? { center, padding, zoom: HOME_ZOOM, pitch: motion.mapIntro.to.pitch }
      : { center: [60, 20] as [number, number], padding, zoom: WORLD_ZOOM, pitch: 0 }
    if (reduceMotion) camera.current?.jumpTo(stop)
    else camera.current?.flyTo({ ...stop, duration: motion.mapIntro.duration })
  }, [center, loaded, reduceMotion, sheetHalf])

  return (
    <Map
      attribution
      attributionPosition={{ bottom: sheetPeek + 8, right: 8 }}
      compass={false}
      logo={false}
      mapStyle={STYLE_URL}
      onDidFinishLoadingMap={() => setLoaded(true)}
      onRegionDidChange={(event) => onZoom(event.nativeEvent.zoom)}
      style={StyleSheet.absoluteFill}
      touchRotate={false}
    >
      <Camera
        initialViewState={{
          center: center ?? [60, 20],
          pitch: motion.mapIntro.from.pitch,
          zoom: center ? motion.mapIntro.from.zoom : WORLD_ZOOM,
        }}
        maxZoom={14}
        ref={camera}
      />
      <GeoJSONSource data={hexes} id="heat">
        <Layer
          id="heat-3d"
          paint={{
            'fill-extrusion-color': heatColor as never,
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-opacity': 0.75,
          }}
          type="fill-extrusion"
        />
      </GeoJSONSource>
      {showYou && center ? (
        <GeoJSONSource data={you} id="you">
          <Layer
            id="you-dot"
            paint={{
              'circle-color': colors.heat3,
              'circle-opacity': 0.4,
              'circle-radius': 14,
              'circle-stroke-color': colors.surface,
              'circle-stroke-width': 3,
            }}
            type="circle"
          />
        </GeoJSONSource>
      ) : null}
    </Map>
  )
}
