import BottomSheet, { BottomSheetFlatList } from '@gorhom/bottom-sheet'
import { timeAgo } from '@thermal/shared/format'
import { useRouter } from 'expo-router'
import { Share, StyleSheet, Text, View } from 'react-native'
import type { Heat, Trending } from '@/src/api/schemas'
import { Banner, Button, Chip, EmptyState, SkeletonRows, TokenRow, type TokenRowProps } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { links } from '@/src/links'
import { useApp } from '@/src/state/app-store'
import { colors, elevation, motion, radius, screenPadding, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const SCOPES = ['near', 'all'] as const
const WINDOWS = ['1h', '24h', '7d'] as const

export interface HotSheetProps {
  heat: Heat | undefined
  loading: boolean
  error: Error | null
  /** Unix seconds of the last failed refresh. */
  failedAt: number
  onRetry: () => void
  trending: Trending | undefined
}

export function HotSheet({ heat, loading, error, failedAt, onRetry, trending }: HotSheetProps) {
  const router = useRouter()
  const { scope, window, setScope, setWindow, area, session } = useApp()
  const hot = heat?.hot ?? []
  const quiet = heat !== undefined && hot.length === 0
  const rows: Omit<TokenRowProps, 'onPress'>[] = quiet
    ? uniqueByMint(trending?.pools ?? [])
    : hot.map((t) => ({ ...t, detail: [copy.heat.buyers(t.buyers), t.trend].filter(Boolean).join(' · ') }))

  const nearby = heat?.area === 'region' ? copy.heat.region : (area?.name ?? copy.heat.near)
  const place = scope === 'all' ? copy.heat.everywhere : nearby
  const subtitle = heat?.people
    ? copy.heat.subtitle(place, window, heat.people)
    : copy.heat.subtitleQuiet(place, window)
  const empty = scope === 'all' ? copy.heat.allEmpty : copy.heat.empty

  const invite = () => void Share.share({ message: copy.heat.inviteMessage(links.site) }).catch(() => undefined)

  return (
    <BottomSheet
      backgroundStyle={styles.sheet}
      enableDynamicSizing={false}
      handleIndicatorStyle={styles.handle}
      index={1}
      snapPoints={[...motion.sheetSnapPoints]}
      style={styles.shadow}
    >
      <BottomSheetFlatList
        ListEmptyComponent={loading ? <SkeletonRows /> : undefined}
        ListFooterComponent={<Text style={styles.footer}>{copy.heat.footer}</Text>}
        ListHeaderComponent={
          <View style={styles.header}>
            <View>
              <Text accessibilityRole="header" style={styles.title}>
                {scope === 'all' ? copy.heat.allSeekersTitle : copy.heat.title}
              </Text>
              <Text style={styles.subtitle}>{subtitle}</Text>
            </View>
            <View style={styles.chips}>
              {SCOPES.map((s) => (
                <Chip key={s} label={copy.heat.scope[s]} onPress={() => setScope(s)} selected={scope === s} />
              ))}
            </View>
            <View style={styles.chips}>
              {WINDOWS.map((w) => (
                <Chip
                  accessibilityLabel={copy.heat.windowLabel[w]}
                  key={w}
                  label={w}
                  onPress={() => setWindow(w)}
                  selected={window === w}
                />
              ))}
            </View>
            {error ? (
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
          <TokenRow {...item} onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: item.mint } })} />
        )}
      />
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
