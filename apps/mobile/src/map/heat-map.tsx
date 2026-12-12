import { Camera, GeoJSONSource, Layer, Map, type CameraRef } from '@maplibre/maplibre-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import type { HeatCell } from '@/src/api/schemas'
import { colors, motion } from '@/src/theme/tokens'
import { HeatLayers } from './heat-layers'
import { cellAt, cellCenter, toFeatures } from './hexes'
import { useGrowth } from './use-growth'

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
/** Wide enough to show people spread across a city, not only one neighbourhood. */
export const HOME_ZOOM = 9.5
const WORLD = { center: [60, 20] as [number, number], zoom: 2, pitch: 0 }

export interface HeatMapProps {
  /** H3 cell the map looks at. Null shows the world. */
  cell: string | null
  /** Show the dot only for the user's own rough area. */
  showYou: boolean
  cells: readonly HeatCell[]
  /** The chosen hexagon. It stays strong while the others fade. */
  selected: string | null
  /** Null when the user touched the map next to all hexagons. */
  onSelect: (cell: string | null) => void
  /** Space the bottom sheet covers when it is low, and when it is half open. */
  sheetPeek: number
  sheetHalf: number
  onZoom: (zoom: number) => void
  /** Someone who has been here before: start at home, without the long flight. */
  returning: boolean
  /** The map is in front of everything else. */
  awake: boolean
}

export function HeatMap(props: HeatMapProps) {
  const { cell, showYou, cells, selected, onSelect, sheetPeek, sheetHalf, onZoom, returning, awake } = props
  const camera = useRef<CameraRef>(null)
  const arrivedOnce = useRef(false)
  const seen = useRef<{ zoom: number; pitch: number }>(WORLD)
  const still = useReducedMotion()
  // A move asked for before the map has its style is lost. Not "map loaded": without a network that never comes.
  const [loaded, setLoaded] = useState(false)
  const [landed, setLanded] = useState(false)
  const center = useMemo(() => (cell ? cellCenter(cell) : null), [cell])
  const chosen = useMemo(() => (selected ? cellCenter(selected) : null), [selected])
  const { growth, grown } = useGrowth(cells, { ready: landed, still, from: center })
  const shown = growth?.cells ?? cells
  const hexes = useMemo(() => toFeatures(shown), [shown])
  const you = useMemo(
    () => ({
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'Point' as const, coordinates: center ?? [0, 0] },
    }),
    [center],
  )
  // Centres on the part of the map above the sheet.
  const padding = useMemo(() => ({ top: 0, right: 0, bottom: sheetHalf, left: 0 }), [sheetHalf])
  const home = useMemo(
    () => ({ padding, ...(center ? { center, zoom: HOME_ZOOM, pitch: motion.mapIntro.to.pitch } : WORLD) }),
    [center, padding],
  )

  useEffect(() => {
    if (!loaded) return
    const jump = still || (returning && !arrivedOnce.current)
    arrivedOnce.current = true
    if (jump) camera.current?.jumpTo(home)
    else camera.current?.flyTo({ ...home, duration: motion.mapIntro.duration })
  }, [home, loaded, returning, still])

  useEffect(() => {
    if (!loaded) return
    // After a flight, the hexagons rise just before the map comes to rest.
    const timer = setTimeout(() => setLanded(true), returning || still ? 0 : motion.mapIntro.duration * 0.75)
    return () => clearTimeout(timer)
  }, [loaded, returning, still])

  useEffect(() => {
    if (!chosen) return
    if (still) camera.current?.jumpTo({ center: chosen, padding })
    else camera.current?.easeTo({ center: chosen, padding, duration: motion.hexGrow.duration })
  }, [chosen, padding, still])

  return (
    <Map
      attribution
      attributionPosition={{ bottom: sheetPeek + 8, right: 8 }}
      compass={false}
      logo={false}
      mapStyle={STYLE_URL}
      onDidFinishLoadingStyle={() => setLoaded(true)}
      onPress={({ nativeEvent: { lngLat } }) => onSelect(cellAt({ lngLat, ...seen.current }, shown)?.id ?? null)}
      onRegionDidChange={({ nativeEvent: { zoom, pitch } }) => {
        seen.current = { zoom, pitch }
        onZoom(zoom)
      }}
      style={StyleSheet.absoluteFill}
      touchRotate={false}
    >
      <Camera
        initialViewState={
          returning || !center ? home : { center, zoom: motion.mapIntro.from.zoom, pitch: motion.mapIntro.from.pitch }
        }
        maxZoom={14}
        ref={camera}
      />
      <GeoJSONSource data={hexes} id="heat">
        <HeatLayers awake={awake} cells={shown} grown={grown} growth={growth} selected={selected} still={still} />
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
