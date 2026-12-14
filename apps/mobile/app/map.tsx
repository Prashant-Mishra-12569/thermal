import { useIsFocused, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Mark } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { byHeat } from '@/src/heat/area'
import { useCheckIn } from '@/src/heat/use-check-in'
import { useHeat, useTrending } from '@/src/heat/use-heat'
import { useMapPass } from '@/src/heat/use-map-pass'
import { HeatMap, HOME_ZOOM, type HeatMapHandle } from '@/src/map/heat-map'
import { zoomStep } from '@/src/map/hexes'
import { CoinsIcon } from '@/src/crowd/coins-icon'
import { LocateButton } from '@/src/map/locate-button'
import { SourceTag } from '@/src/map/source-tag'
import { OfflineNote } from '@/src/offline/offline-note'
import { HotSheet } from '@/src/sheets/hot-sheet'
import { useApp } from '@/src/state/app-store'
import { useAppActive } from '@/src/state/use-app-active'
import { colors, elevation, radius, screenPadding, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const NO_CELLS: never[] = []
/** For a list without a map. */
const ANY_ZOOM = 4

export default function MapScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const { scope, window, area, session, ghost, room } = useApp()
  const map = useRef<HeatMapHandle>(null)
  const sheetTop = useSharedValue(height * 0.5)
  const [there, setThere] = useState(true)
  const focused = useIsFocused()
  const active = useAppActive()
  const [zoom, setZoom] = useState<number>(zoomStep(HOME_ZOOM))
  // The zoom is held with the chosen hexagon, so zooming around it does not swap it for one of another size.
  const [chosen, setChosen] = useState<{ id: string; zoom: number } | null>(null)
  useCheckIn()

  const { heat, fresh, offline, error, failedAt, loading, retry } = useHeat({
    scope,
    window,
    cell: area?.cell,
    room: room?.id,
    zoom: chosen?.zoom ?? zoom,
  })
  // Share to see: opens the map near the user once they agreed to count there.
  const pass = useMapPass(scope === 'room' ? undefined : heat?.locked)
  // Quiet here? Then show what is hot elsewhere: Seeker owners first, all of Solana if even they are quiet.
  const quiet = heat !== undefined && heat.hot.length === 0
  const { heat: elsewhere } = useHeat({ scope: 'all', window, zoom: ANY_ZOOM }, { on: quiet && scope !== 'all' })
  const trending = useTrending(quiet && (scope === 'all' || elsewhere?.hot.length === 0))
  const [returning] = useState(heat !== undefined)

  const cells = heat?.cells ?? NO_CELLS
  const selected = cells.find((cell) => cell.id === chosen?.id) ?? null
  // Too few people are left there to show it, so go back to the list.
  if (chosen && fresh && !selected) setChosen(null)

  const choose = (id: string | null) => setChosen((now) => (id ? { id, zoom: now?.zoom ?? zoom } : null))
  // With a screen reader: from the hottest area to the next one, and around.
  const next = () => {
    const ranked = byHeat(cells)
    choose(ranked[(ranked.findIndex((cell) => cell.id === selected?.id) + 1) % ranked.length]?.id ?? null)
  }

  const closable = focused && selected !== null
  useEffect(() => {
    if (!closable) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setChosen(null)
      return true
    })
    return () => subscription.remove()
  }, [closable])

  return (
    <View style={styles.screen}>
      <HeatMap
        awake={focused && active}
        // Without hexagons somewhere else there is nothing to fly to, so the map stays where it is.
        cell={scope === 'all' && cells.length > 0 ? null : (area?.cell ?? null)}
        cells={cells}
        onSelect={choose}
        onThere={setThere}
        onZoom={(z) => setZoom(zoomStep(z))}
        ref={map}
        returning={returning}
        selected={selected?.id ?? null}
        sheetHalf={height * 0.5}
        sheetPeek={height * 0.18}
        showYou={area?.source === 'shared' && !ghost}
      />
      <View pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + spacing.sm }]}>
        <View pointerEvents="box-none" style={styles.bar}>
          <Pressable
            accessibilityLabel={copy.settings.open}
            accessibilityRole="button"
            onPress={() => router.push('/settings')}
            style={[styles.avatar, session?.tier === 'seeker' && styles.seeker]}
          >
            <Mark size={30} />
          </Pressable>
          <Pressable
            accessibilityLabel={copy.ask.bar}
            accessibilityRole="button"
            onPress={() => router.push('/ask')}
            style={({ pressed }) => [styles.ask, pressed && styles.pressed]}
          >
            <Svg aria-hidden height={20} viewBox="0 0 20 20" width={20}>
              <Circle cx={8.5} cy={8.5} fill="none" r={5.6} stroke={colors.ink} strokeWidth={1.9} />
              <Path d="M12.8 12.8 L17 17" stroke={colors.ink} strokeLinecap="round" strokeWidth={1.9} />
            </Svg>
            <Text numberOfLines={1} style={styles.askLabel}>
              {copy.ask.bar}
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel={copy.coins.open}
            accessibilityRole="button"
            onPress={() => router.push('/coins')}
            style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}
          >
            <CoinsIcon />
          </Pressable>
        </View>
        {offline ? <OfflineNote updatedAt={heat?.updatedAt} /> : null}
      </View>
      <SourceTag sheetTop={sheetTop} screenHeight={height} />
      <LocateButton
        label={
          area?.source === 'shared'
            ? copy.heat.locate.shared
            : area?.name
              ? copy.heat.locate.city(area.name)
              : copy.heat.locate.none
        }
        onPress={() => (area ? map.current?.goHome() : router.push('/location'))}
        screenHeight={height}
        sheetTop={sheetTop}
        there={there && area !== null}
      />
      <HotSheet
        elsewhere={quiet && scope !== 'all' ? elsewhere : undefined}
        error={error}
        failedAt={failedAt}
        heat={heat}
        loading={loading}
        offline={offline}
        onAgree={pass.agree}
        opening={pass.opening}
        onBack={() => choose(null)}
        onNext={next}
        onRetry={retry}
        selected={selected}
        sheetTop={sheetTop}
        trending={trending}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.paper, flex: 1 },
  top: {
    gap: spacing.sm,
    left: 0,
    paddingHorizontal: screenPadding,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  bar: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  ask: {
    ...elevation.card,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.chip,
    flex: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    height: touch.min,
    paddingHorizontal: spacing.lg,
  },
  askLabel: { ...typography.lead, color: colors.ink2, flexShrink: 1 },
  pressed: { opacity: 0.7 },
  avatar: {
    ...elevation.card,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.surface,
    borderRadius: radius.chip,
    borderWidth: 2,
    height: touch.min,
    justifyContent: 'center',
    width: touch.min,
  },
  seeker: { borderColor: colors.seekerGold },
})
