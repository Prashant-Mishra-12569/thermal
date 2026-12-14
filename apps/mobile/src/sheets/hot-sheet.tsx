import BottomSheet, { BottomSheetFlatList } from '@gorhom/bottom-sheet'
import { timeAgo } from '@thermal/shared/format'
import { useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Pressable, Share, StyleSheet, Text, View } from 'react-native'
import type { SharedValue } from 'react-native-reanimated'
import type { Heat, HeatCell, Trending } from '@/src/api/schemas'
import {
  Banner,
  Button,
  EmptyState,
  Nudge,
  Segmented,
  SkeletonRows,
  TokenRow,
  type TokenRowProps,
} from '@/src/components'
import { useScreenReader } from '@/src/components/use-screen-reader'
import { copy } from '@/src/copy/strings'
import { links } from '@/src/links'
import { useApp } from '@/src/state/app-store'
import { useNow } from '@/src/state/use-now'
import { colors, elevation, motion, radius, screenPadding, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { AreaView } from './area-view'
import { FirstThree } from './first-three'
import { MapLock } from './map-lock'
import { WindowPicker } from './window-picker'

const HALF = 1
/** Seconds. The server keeps an answer for a minute, so anything younger is simply now. */
const OLD = 180

export interface HotSheetProps {
  heat: Heat | undefined
  loading: boolean
  error: Error | null
  /** Unix seconds of the last failed refresh. */
  failedAt: number
  onRetry: () => void
  trending: Trending | undefined
  /** "All Seekers", when it is quiet here. */
  elsewhere: Heat | undefined
  offline: boolean
  /** The hexagon the user touched. The sheet is about that area then. */
  selected: HeatCell | null
  onBack: () => void
  /** Goes to the next area, the warmest first. */
  onNext: () => void
  /** Kept up to date with where the sheet is, for what rides on it. */
  sheetTop: SharedValue<number>
  /** Asking the server to open the map near the user. */
  opening?: boolean
  /** The user read that opening the map counts their buys, and wants to see it. */
  onAgree?: () => void
}

export function HotSheet(props: HotSheetProps) {
  const { heat, loading, error, failedAt, onRetry, trending, elsewhere, offline, selected, onBack, onNext, sheetTop } =
    props
  const { opening = false, onAgree = () => undefined } = props
  const router = useRouter()
  const { scope, setScope, window, area, session, room, alerts } = useApp()
  const sheet = useRef<BottomSheet>(null)
  const screenReader = useScreenReader()
  const now = useNow(30_000)
  const quiet = heat !== undefined && heat.hot.length === 0
  // Public trades of people who are not on Thermal. Nothing here may suggest that they are, or that they are near.
  const sample = heat?.source === 'seeker-sample'
  const { sample: sampleWords } = copy.heat
  const inRoom = scope === 'room' && room !== null
  // Share to see: nothing near the user is shown until they count there too.
  const locked = !inRoom ? heat?.locked : undefined
  const lockedNear = scope === 'near' ? locked : undefined
  const others = quiet && elsewhere?.hot.length ? elsewhere : undefined
  const rows: Omit<TokenRowProps, 'onPress'>[] = others
    ? tokenRows(others)
    : quiet
      ? uniqueByMint(trending?.pools ?? [])
      : heat
        ? tokenRows(heat)
        : []

  const nearby = heat?.area === 'region' ? copy.heat.region : (area?.name ?? copy.heat.near)
  const place = scope === 'all' ? copy.heat.everywhere : inRoom ? copy.rooms.inRoom : nearby
  const title = scope === 'all' ? copy.heat.allSeekersTitle : inRoom ? room.name : copy.heat.title
  const subtitle = sample
    ? sampleWords.subtitle(heat.sampleSize)
    : heat?.people
      ? copy.heat.subtitle(place, window, heat.people)
      : copy.heat.subtitleQuiet(place, window)
  const empty =
    scope === 'all'
      ? { ...copy.heat.allEmpty, ...(sample && { body: sampleWords.empty }) }
      : inRoom
        ? copy.rooms.empty
        : copy.heat.empty
  // Offline and after a failed refresh there is a notice that already says how old it is.
  const old = heat !== undefined && !offline && !error && now / 1000 - heat.updatedAt > OLD

  const invite = () => void Share.share({ message: copy.heat.inviteMessage(links.site) }).catch(() => undefined)

  const areaOpen = selected !== null
  useEffect(() => {
    if (areaOpen) sheet.current?.snapToIndex(HALF)
  }, [areaOpen])

  return (
    <BottomSheet
      // Otherwise a screen reader sees the whole sheet as one thing.
      accessible={false}
      animatedPosition={sheetTop}
      backgroundStyle={styles.sheet}
      enableDynamicSizing={false}
      handleIndicatorStyle={styles.handle}
      index={HALF}
      ref={sheet}
      snapPoints={[...motion.sheetSnapPoints]}
      style={styles.shadow}
    >
      {selected && heat ? (
        <AreaView cell={selected} cells={heat.cells} onBack={onBack} onNext={screenReader ? onNext : undefined} />
      ) : (
        <BottomSheetFlatList
          ListEmptyComponent={
            loading && offline ? (
              <EmptyState body={copy.states.offlineBody} title={copy.states.offlineTitle} />
            ) : loading ? (
              <SkeletonRows />
            ) : undefined
          }
          ListFooterComponent={<Text style={styles.footer}>{sample ? sampleWords.footer : copy.heat.footer}</Text>}
          ListHeaderComponent={
            <View style={styles.header}>
              <View>
                <View style={styles.top}>
                  <Text accessibilityRole="header" style={styles.title}>
                    {title}
                  </Text>
                  <WindowPicker />
                </View>
                <Text style={styles.subtitle}>{subtitle}</Text>
                {sample ? <Text style={styles.subtitle}>{sampleWords.note}</Text> : null}
                {locked && scope === 'all' ? <Text style={styles.subtitle}>{copy.heat.lock.places}</Text> : null}
                {old ? (
                  <Text style={styles.subtitle}>{copy.common.updated(timeAgo(now / 1000, heat.updatedAt))}</Text>
                ) : null}
              </View>
              <View style={styles.scopes}>
                <Segmented
                  onChange={setScope}
                  options={[
                    { value: 'near', label: copy.heat.scope.near },
                    ...(room ? [{ value: 'room' as const, label: room.name }] : []),
                    { value: 'all', label: copy.heat.scope.all },
                  ]}
                  value={scope}
                />
                {room ? null : (
                  <Pressable
                    accessibilityLabel={copy.rooms.chipLabel}
                    accessibilityRole="button"
                    onPress={() => router.push('/room')}
                    style={({ pressed }) => [styles.join, pressed && styles.pressed]}
                  >
                    <Text style={styles.joinLabel}>{`+ ${copy.rooms.chip}`}</Text>
                  </Pressable>
                )}
              </View>
              {screenReader && heat?.cells.length ? (
                <Button label={copy.area.explore} onPress={onNext} variant="secondary" />
              ) : null}
              {error && !offline ? (
                <Banner
                  action={{ label: copy.common.tryAgain, onPress: onRetry }}
                  message={heat ? copy.heat.stale(timeAgo(failedAt, heat.updatedAt)) : error.message}
                  tone="caution"
                />
              ) : null}
              {lockedNear ? (
                <MapLock locked={lockedNear} onAgree={onAgree} opening={opening} />
              ) : quiet ? (
                <FirstThree body={empty.body} title={empty.title} />
              ) : null}
              {lockedNear ? null : inRoom ? (
                <Button label={copy.rooms.invite} onPress={() => router.push('/room')} variant="secondary" />
              ) : area?.source !== 'shared' ? (
                <Nudge {...copy.heat.nudge.area} onPress={() => router.push('/location')} />
              ) : !session ? (
                <Nudge {...copy.heat.nudge.wallet} onPress={() => router.push('/connect')} />
              ) : alerts === 'unset' ? (
                <Nudge {...copy.heat.nudge.alerts} onPress={() => router.push('/settings')} />
              ) : quiet ? (
                <Button label={copy.heat.empty.invite} onPress={invite} variant="secondary" />
              ) : null}
              {quiet && rows.length ? (
                <View style={styles.more}>
                  <Text accessibilityRole="header" style={styles.section}>
                    {others ? copy.heat.elsewhere : copy.heat.trending}
                  </Text>
                  <Text style={styles.subtitle}>
                    {others?.source === 'seeker-sample'
                      ? `${sampleWords.subtitle(others.sampleSize)}. ${sampleWords.note}`
                      : others
                        ? copy.heat.elsewhereNote
                        : copy.heat.trendingNote}
                  </Text>
                </View>
              ) : null}
            </View>
          }
          contentContainerStyle={styles.content}
          data={rows}
          keyExtractor={(row: (typeof rows)[number]) => row.mint}
          renderItem={({ item }: { item: (typeof rows)[number] }) => (
            <TokenRow
              {...item}
              onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: item.mint } })}
            />
          )}
        />
      )}
    </BottomSheet>
  )
}

/** Says whose buys they are: a sample of public trades is never counted like people on Thermal. */
function tokenRows({ hot, source }: Heat): Omit<TokenRowProps, 'onPress'>[] {
  const buyers = source === 'seeker-sample' ? copy.heat.sample.buyers : copy.heat.buyers
  const most = Math.max(1, ...hot.map((t) => t.buyers))
  return hot.map((t) => ({
    ...t,
    heat: 0.15 + 0.75 * (t.buyers / most),
    // Three facts do not fit on one line. What people did with it says more than the direction.
    detail: [buyers(t.buyers), t.holding != null ? copy.heat.holding(t.holding) : t.trend].filter(Boolean).join(' · '),
  }))
}

/** One token can have several trending pools. Keeps the first. */
function uniqueByMint<T extends { mint: string }>(items: readonly T[]): T[] {
  return items.filter((item, i) => items.findIndex((other) => other.mint === item.mint) === i)
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: colors.surface, borderRadius: radius.sheet },
  shadow: { ...elevation.sheet, borderRadius: radius.sheet },
  handle: { backgroundColor: colors.ink3, width: 40 },
  content: { paddingBottom: spacing.giant, paddingHorizontal: screenPadding },
  header: { gap: spacing.md, paddingBottom: spacing.sm },
  top: { alignItems: 'center', columnGap: spacing.md, flexDirection: 'row', marginBottom: 2 },
  title: { ...typography.heading, color: colors.ink, flex: 1 },
  section: { ...typography.heading, color: colors.ink, fontSize: 24, lineHeight: 28 },
  subtitle: { ...typography.caption, color: colors.ink2 },
  scopes: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row' },
  join: {
    alignItems: 'center',
    borderColor: colors.hairline,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    justifyContent: 'center',
    minHeight: touch.chip + 8,
    paddingHorizontal: spacing.md,
  },
  joinLabel: { ...typography.body, color: colors.ink },
  pressed: { opacity: 0.6 },
  more: { gap: 2, paddingTop: spacing.sm },
  footer: { ...typography.caption, color: colors.ink2, paddingTop: spacing.lg },
})
