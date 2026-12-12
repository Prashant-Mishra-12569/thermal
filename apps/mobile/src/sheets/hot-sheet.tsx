import BottomSheet, { BottomSheetFlatList } from '@gorhom/bottom-sheet'
import { timeAgo } from '@thermal/shared/format'
import { useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Share, StyleSheet, Text, View } from 'react-native'
import type { Heat, HeatCell, Trending } from '@/src/api/schemas'
import { Banner, Button, Chip, EmptyState, SkeletonRows, TokenRow, type TokenRowProps } from '@/src/components'
import { useScreenReader } from '@/src/components/use-screen-reader'
import { copy } from '@/src/copy/strings'
import { links } from '@/src/links'
import { useApp } from '@/src/state/app-store'
import { useNow } from '@/src/state/use-now'
import { colors, elevation, motion, radius, screenPadding, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { AreaView } from './area-view'
import { WindowChips } from './window-chips'

const SCOPES = ['near', 'all'] as const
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
  offline: boolean
  /** The hexagon the user touched. The sheet is about that area then. */
  selected: HeatCell | null
  onBack: () => void
  /** Goes to the next area, the warmest first. */
  onNext: () => void
}

export function HotSheet(props: HotSheetProps) {
  const { heat, loading, error, failedAt, onRetry, trending, offline, selected, onBack, onNext } = props
  const router = useRouter()
  const { scope, setScope, window, area, session } = useApp()
  const sheet = useRef<BottomSheet>(null)
  const screenReader = useScreenReader()
  const now = useNow(30_000)
  const hot = heat?.hot ?? []
  const quiet = heat !== undefined && hot.length === 0
  // Public trades of people who are not on Thermal. Nothing here may suggest that they are, or that they are near.
  const sample = heat?.source === 'seeker-sample'
  const { sample: sampleWords } = copy.heat
  const buyers = sample ? sampleWords.buyers : copy.heat.buyers
  const rows: Omit<TokenRowProps, 'onPress'>[] = quiet
    ? uniqueByMint(trending?.pools ?? [])
    : hot.map((t) => ({ ...t, detail: [buyers(t.buyers), t.trend].filter(Boolean).join(' · ') }))

  const nearby = heat?.area === 'region' ? copy.heat.region : (area?.name ?? copy.heat.near)
  const place = scope === 'all' ? copy.heat.everywhere : nearby
  const subtitle = sample
    ? sampleWords.subtitle(heat.sampleSize)
    : heat?.people
      ? copy.heat.subtitle(place, window, heat.people)
      : copy.heat.subtitleQuiet(place, window)
  const empty =
    scope === 'all' ? { ...copy.heat.allEmpty, ...(sample && { body: sampleWords.empty }) } : copy.heat.empty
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
                <Text accessibilityRole="header" style={styles.title}>
                  {scope === 'all' ? copy.heat.allSeekersTitle : copy.heat.title}
                </Text>
                <Text style={styles.subtitle}>{subtitle}</Text>
                {sample ? <Text style={styles.subtitle}>{sampleWords.note}</Text> : null}
                {old ? (
                  <Text style={styles.subtitle}>{copy.common.updated(timeAgo(now / 1000, heat.updatedAt))}</Text>
                ) : null}
              </View>
              <View style={styles.chips}>
                {SCOPES.map((s) => (
                  <Chip key={s} label={copy.heat.scope[s]} onPress={() => setScope(s)} selected={scope === s} />
                ))}
              </View>
              <WindowChips />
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
              {area?.source === 'city' ? (
                <Banner
                  action={{ label: copy.heat.shareArea, onPress: () => router.push('/location') }}
                  message={copy.city.body}
                />
              ) : !session ? (
                <Banner
                  action={{ label: copy.connect.button, onPress: () => router.push('/connect') }}
                  message={copy.heat.signInToCount}
                />
              ) : null}
              {quiet ? (
                <EmptyState body={empty.body} title={empty.title}>
                  <Button label={copy.heat.empty.invite} onPress={invite} />
                  {scope === 'near' ? (
                    <Button label={copy.heat.empty.seeAll} onPress={() => setScope('all')} variant="secondary" />
                  ) : null}
                </EmptyState>
              ) : null}
              {quiet && rows.length ? (
                <View>
                  <Text accessibilityRole="header" style={styles.section}>
                    {copy.heat.trending}
                  </Text>
                  <Text style={styles.subtitle}>{copy.heat.trendingNote}</Text>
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

/** One token can have several trending pools. Keeps the first. */
function uniqueByMint<T extends { mint: string }>(items: readonly T[]): T[] {
  return items.filter((item, i) => items.findIndex((other) => other.mint === item.mint) === i)
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: colors.surface, borderRadius: radius.sheet },
  shadow: { ...elevation.sheet, borderRadius: radius.sheet },
  handle: { backgroundColor: colors.ink3, width: 40 },
  content: { paddingBottom: spacing.giant, paddingHorizontal: screenPadding },
  header: { gap: spacing.sm, paddingBottom: spacing.sm },
  title: { ...typography.title, color: colors.ink },
  section: { ...typography.headline, color: colors.ink },
  subtitle: { ...typography.caption, color: colors.ink2 },
  chips: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap' },
  footer: { ...typography.caption, color: colors.ink2, paddingTop: spacing.lg },
})
