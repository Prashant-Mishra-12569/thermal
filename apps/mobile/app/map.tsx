import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Mark } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { useCheckIn } from '@/src/heat/use-check-in'
import { useHeat, useTrending } from '@/src/heat/use-heat'
import { links } from '@/src/links'
import { HeatMap, HOME_ZOOM } from '@/src/map/heat-map'
import { zoomStep } from '@/src/map/hexes'
import { HotSheet } from '@/src/sheets/hot-sheet'
import { useApp } from '@/src/state/app-store'
import { colors, elevation, radius, screenPadding, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const NO_CELLS: never[] = []

export default function MapScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const { scope, window, area, session, ghost } = useApp()
  const [zoom, setZoom] = useState<number>(zoomStep(HOME_ZOOM))
  useCheckIn()

  const heat = useHeat({ scope, window, cell: area?.cell, zoom })
  const trending = useTrending(heat.data !== undefined && heat.data.hot.length === 0)

  return (
    <View style={styles.screen}>
      <HeatMap
        cell={scope === 'all' ? null : (area?.cell ?? null)}
        cells={heat.data?.cells ?? NO_CELLS}
        onZoom={(z) => setZoom(zoomStep(z))}
        sheetHalf={height * 0.5}
        sheetPeek={height * 0.18}
        showYou={area?.source === 'shared' && !ghost}
      />
      <View pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable
          accessibilityLabel={copy.settings.open}
          accessibilityRole="button"
          onPress={() => router.push('/settings')}
          style={[styles.avatar, session?.tier === 'seeker' && styles.seeker]}
        >
          <Mark size={30} />
        </Pressable>
        <Pressable
          accessibilityRole="link"
          hitSlop={10}
          onPress={() => void Linking.openURL(links.coingecko)}
          style={styles.source}
        >
          <Text style={styles.sourceLabel}>{copy.heat.source}</Text>
        </Pressable>
      </View>
      <HotSheet
        error={heat.error}
        failedAt={Math.floor(heat.errorUpdatedAt / 1000)}
        heat={heat.data}
        loading={heat.isPending}
        onRetry={() => void heat.refetch()}
        trending={trending.data}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.paper, flex: 1 },
  top: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    left: 0,
    paddingHorizontal: screenPadding,
    position: 'absolute',
    right: 0,
    top: 0,
  },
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
  source: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  sourceLabel: { ...typography.caption, color: colors.ink },
})
