import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Polygon } from 'react-native-svg'
import type { Crowd, Move, OwnCoin } from '@/src/api/schemas'
import { Banner, Nudge, Screen, SkeletonRows, TokenIcon, TokenRow } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { crowdLine, moodOf, ownPriceLine, type Mood } from '@/src/crowd/words'
import { BackButton } from '@/src/nav/back-button'
import { api } from '@/src/services'
import { useApp } from '@/src/state/app-store'
import { hexPoints } from '@/src/theme/hex-shape'
import { colors, elevation, radius, spacing } from '@/src/theme/tokens'
import { numeric, typography } from '@/src/theme/typography'
import { tokenLabel } from '@/src/token/mint'

const FRESH_MS = 5 * 60_000

/** The user's own coins next to what everyone else does with them, and where the crowd is going. */
export default function Coins() {
  const router = useRouter()
  const address = useApp((s) => s.session?.address)
  const alerts = useApp((s) => s.alerts)
  const own = useQuery({
    queryKey: ['coins', address],
    queryFn: api.coins,
    enabled: address !== undefined,
    staleTime: FRESH_MS,
  })
  const moves = useQuery({ queryKey: ['moves'], queryFn: api.moves, staleTime: 60_000 })
  // Trouble first, then by value.
  const coins = [...(own.data ?? [])].sort(
    (a, b) => Number(moodOf(b.crowd) === 'leaving') - Number(moodOf(a.crowd) === 'leaving') || b.valueUsd - a.valueUsd,
  )

  return (
    <Screen>
      <BackButton />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.coins.title}
      </Text>
      <Text style={styles.lead}>{copy.coins.body}</Text>
      {address === undefined ? (
        <Nudge {...copy.coins.signIn} onPress={() => router.push('/connect')} />
      ) : own.error && !own.data ? (
        <Banner
          action={{ label: copy.common.tryAgain, onPress: () => void own.refetch() }}
          message={own.error.message}
          tone="caution"
        />
      ) : own.isPending ? (
        <SkeletonRows count={3} />
      ) : coins.length === 0 ? (
        <Text style={styles.body}>{copy.coins.empty}</Text>
      ) : (
        coins.map((coin) => <Coin coin={coin} key={coin.mint} />)
      )}
      {coins.length > 0 && alerts === 'unset' ? (
        <Nudge {...copy.heat.nudge.alerts} onPress={() => router.push('/settings')} />
      ) : null}

      <View style={styles.moves}>
        <Text accessibilityRole="header" style={styles.heading}>
          {copy.coins.moves}
        </Text>
        {moves.data ? (
          <Text style={styles.small}>
            {moves.data.source === 'community' ? copy.coins.movesOwn : copy.coins.movesBody(moves.data.size)}
          </Text>
        ) : null}
        {moves.isPending ? <SkeletonRows count={3} /> : null}
        {moves.error && !moves.data ? <Banner message={moves.error.message} tone="caution" /> : null}
        {moves.data ? <Direction mood="leaving" rows={moves.data.leaving} title={copy.coins.out} /> : null}
        {moves.data ? <Direction mood="arriving" rows={moves.data.arriving} title={copy.coins.in} /> : null}
        {moves.data && !moves.data.leaving.length && !moves.data.arriving.length ? (
          <Text style={styles.body}>{copy.coins.stillMoves}</Text>
        ) : null}
      </View>
    </Screen>
  )
}

function Coin({ coin }: { coin: OwnCoin }) {
  const router = useRouter()
  const label = tokenLabel(coin.mint, coin.symbol)
  const mood = moodOf(coin.crowd)
  const price = ownPriceLine(coin.paid, coin.crowd?.paid ?? null)
  const worth = `$${coin.valueUsd.toFixed(2)}`
  const line = crowdLine(coin.crowd)
  return (
    <Pressable
      accessibilityLabel={[label, copy.coins.worth(worth), mood === 'leaving' && copy.coins.leaving, line, price]
        .filter(Boolean)
        .join('. ')}
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: coin.mint } })}
      style={({ pressed }) => [styles.card, mood === 'leaving' && styles.leaving, pressed && styles.pressed]}
    >
      <View style={styles.top}>
        <TokenIcon heat={HEAT[mood]} image={coin.image} label={label} mint={coin.mint} size={52} />
        <View style={styles.words}>
          <Text style={styles.name}>{label}</Text>
          <Text style={styles.line}>{mood === 'steady' ? line : `${copy.coins[mood]}: ${line}`}</Text>
        </View>
        <Text style={styles.worth}>{worth}</Text>
      </View>
      {coin.crowd?.buyers ? <Meter crowd={coin.crowd} /> : null}
      {price ? <Text style={styles.small}>{price}</Text> : null}
    </Pressable>
  )
}

const HEAT: Record<Mood, number | undefined> = { leaving: undefined, arriving: 0.9, steady: 0.5 }

const TEN = Array.from({ length: 10 }, (_, i) => i)

/** Ten hexagons: how many of ten buyers still have it. */
function Meter({ crowd }: { crowd: Crowd }) {
  if (crowd.holding === null || crowd.buyers === null) return null
  const share = crowd.holding === 'few' ? 0 : crowd.holding / crowd.buyers
  const lit = share > 0 ? Math.max(1, Math.round(share * 10)) : 0
  return (
    <View accessible style={styles.meter}>
      <Svg aria-hidden height={20} viewBox="0 0 180 20" width={180}>
        {TEN.map((i) => (
          <Polygon fill={i < lit ? colors.heat3 : colors.hairline} key={i} points={hexPoints(9 + i * 18, 10, 9)} />
        ))}
      </Svg>
      <Text style={styles.small}>
        {crowd.holding === 'few' ? copy.crowd.still.few : copy.crowd.holds(crowd.holding, crowd.buyers)}
      </Text>
    </View>
  )
}

function Direction({ title, rows, mood }: { title: string; rows: readonly Move[]; mood: Mood }) {
  const router = useRouter()
  if (!rows.length) return null
  const few = copy.coins.few
  return (
    <View style={styles.direction}>
      <Text accessibilityRole="header" style={styles.name}>
        {title}
      </Text>
      <View style={styles.list}>
        {rows.map((row) => (
          <TokenRow
            {...row}
            detail={copy.coins.balance(String(row.boughtToday ?? few), String(row.soldToday ?? few))}
            heat={HEAT[mood]}
            key={row.mint}
            onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: row.mint } })}
          />
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  lead: { ...typography.lead, color: colors.ink2 },
  heading: { ...typography.heading, color: colors.ink },
  body: { ...typography.body, color: colors.ink2 },
  small: { ...typography.caption, color: colors.ink2 },
  card: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 2,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  leaving: { borderColor: colors.heat4 },
  pressed: { opacity: 0.7 },
  top: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  words: { flex: 1 },
  name: { ...typography.headline, color: colors.ink },
  line: { ...typography.body, color: colors.ink },
  worth: { ...numeric('body'), color: colors.ink },
  meter: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  moves: { gap: spacing.xs, marginTop: spacing.xxl },
  direction: { gap: spacing.sm, marginTop: spacing.md },
  list: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
})
