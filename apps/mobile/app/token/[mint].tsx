import { formatPct, formatPrice, timeAgo } from '@thermal/shared/format'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import type { TokenBundle } from '@/src/api/schemas'
import {
  Banner,
  Button,
  EmptyState,
  Pill,
  PriceChart,
  SafetyCard,
  Screen,
  SkeletonRows,
  TokenIcon,
} from '@/src/components'
import { copy } from '@/src/copy/strings'
import { CrowdCard } from '@/src/crowd/crowd-card'
import { BackButton } from '@/src/nav/back-button'
import { OfflineNote } from '@/src/offline/offline-note'
import { useOffline } from '@/src/offline/use-offline'
import { useApp } from '@/src/state/app-store'
import { useNow } from '@/src/state/use-now'
import { colors, spacing, touch } from '@/src/theme/tokens'
import { fonts, numeric, typography } from '@/src/theme/typography'
import { readMint, tokenLabel } from '@/src/token/mint'
import { TokenNotFound } from '@/src/token/not-found'
import { isUnknownToken, useSavedToken, useToken } from '@/src/token/use-token'

/** Also opens from links like thermal://token/<mint>, so the address is checked first. */
export default function TokenScreen() {
  const mint = readMint(useLocalSearchParams<{ mint: string }>().mint)
  return mint ? <Token key={mint} mint={mint} /> : <TokenNotFound />
}

function Token({ mint }: { mint: string }) {
  const router = useRouter()
  const signedIn = useApp((s) => s.session !== null)
  const offline = useOffline()
  const { data: live, error, errorUpdatedAt, isFetching, refetch } = useToken(mint)
  const saved = useSavedToken(mint)
  const data = live ?? saved
  if (!live && isUnknownToken(error)) return <TokenNotFound />

  const label = tokenLabel(mint, data?.token.symbol)
  const buy = () =>
    router.push(
      signedIn ? { pathname: '/buy/[mint]', params: { mint } } : { pathname: '/connect', params: { buy: mint } },
    )
  const retry = { label: copy.common.tryAgain, onPress: () => void refetch() }

  return (
    <Screen
      // A saved price or safety check can be hours old. Fine to look at, not to buy on.
      actions={data ? <Button disabled={!live} label={copy.token.buy(label)} onPress={buy} /> : undefined}
    >
      <BackButton />
      {data ? (
        <>
          {offline ? (
            <OfflineNote updatedAt={data.updatedAt} />
          ) : error ? (
            <Banner
              action={retry}
              message={copy.heat.stale(timeAgo(errorUpdatedAt / 1000, data.updatedAt))}
              tone="caution"
            />
          ) : !live ? (
            <Saved updatedAt={data.updatedAt} />
          ) : data.stale ? (
            <Stale updatedAt={data.updatedAt} />
          ) : null}
          <Details data={data} label={label} />
        </>
      ) : offline ? (
        <EmptyState body={copy.states.offlineBody} title={copy.states.offlineTitle} />
      ) : error && !isFetching ? (
        <Banner action={retry} message={error.message} tone="caution" />
      ) : (
        <SkeletonRows count={5} />
      )}
    </Screen>
  )
}

/** A saved copy, while the fresh one is on its way. */
function Saved({ updatedAt }: { updatedAt: number }) {
  const now = useNow(30_000)
  return <Text style={styles.caption}>{copy.common.updated(timeAgo(now / 1000, updatedAt))}</Text>
}

function Stale({ updatedAt }: { updatedAt: number }) {
  const now = useNow(30_000)
  return <Banner message={copy.states.marketSlow(timeAgo(now / 1000, updatedAt))} tone="caution" />
}

function Details({ data, label }: { data: TokenBundle; label: string }) {
  const { token, chart, local, crowd, safety, pool } = data
  const change = token.change24h === null ? null : copy.token.change(formatPct(token.change24h, { signed: true }))
  return (
    <>
      <View style={styles.header}>
        <TokenIcon image={token.image} label={label} mint={token.mint} on="paper" size={56} />
        <View style={styles.words}>
          <Text accessibilityRole="header" style={styles.symbol}>
            {label}
          </Text>
          {token.name && token.name.toLowerCase() !== label.toLowerCase() ? (
            <Text style={styles.body}>{token.name}</Text>
          ) : null}
        </View>
        <Pill verdict={safety.verdict} />
      </View>
      <View style={styles.numbers}>
        <Text style={token.price === null ? styles.body : styles.price}>
          {token.price === null ? copy.token.noPrice : formatPrice(token.price)}
        </Text>
        {change ? <Text style={styles.change}>{change}</Text> : null}
      </View>
      {crowd ? <CrowdCard crowd={crowd} label={label} mint={token.mint} price={token.price} /> : null}
      <PriceChart points={chart} />
      {local.buyers === null ? null : <Local buyers={local.buyers} area={local.area} trend={local.trend} />}
      <SafetyCard
        checks={safety.checks}
        label={label}
        someUnavailable={safety.someUnavailable}
        verdict={safety.verdict}
      />
      {pool?.url.startsWith('https://www.geckoterminal.com/') ? (
        <Pressable
          accessibilityHint={copy.token.poolHint}
          accessibilityRole="link"
          onPress={() => void Linking.openURL(pool.url).catch(() => undefined)}
          style={styles.pool}
        >
          <Text style={styles.link}>{copy.token.pool}</Text>
        </Pressable>
      ) : null}
    </>
  )
}

function Local({ buyers, trend, area }: { buyers: number; trend: string | null; area: TokenBundle['local']['area'] }) {
  const window = useApp((s) => s.window)
  return (
    <View accessible style={styles.local}>
      <Text style={styles.headline}>{[copy.token.buyers(buyers, area), trend].filter(Boolean).join(' · ')}</Text>
      <Text style={styles.caption}>{copy.token.inWindow[window]}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  // Wraps, so the verdict moves below the name when the text is large.
  header: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  words: { flexBasis: 120, flexGrow: 1, flexShrink: 1 },
  symbol: { ...typography.title, color: colors.ink },
  body: { ...typography.body, color: colors.ink2 },
  numbers: { alignItems: 'baseline', columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap' },
  price: { color: colors.ink, fontFamily: fonts.mono, fontSize: 28, fontVariant: ['tabular-nums'], lineHeight: 36 },
  change: { ...numeric('body'), color: colors.ink },
  local: { gap: spacing.xs },
  headline: { ...typography.headline, color: colors.ink },
  caption: { ...typography.caption, color: colors.ink2 },
  pool: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: touch.min },
  link: { ...typography.body, color: colors.ink, textDecorationLine: 'underline' },
})
