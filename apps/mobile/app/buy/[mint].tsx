import { useQueryClient } from '@tanstack/react-query'
import { formatPct, formatPrice } from '@thermal/shared/format'
import * as Haptics from 'expo-haptics'
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router'
import { useState } from 'react'
import { Keyboard, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { Balances, Order, PayToken } from '@/src/api/schemas'
import { formatAmount, formatUsd, parseUsd, PRESETS } from '@/src/buy/amount'
import { isExpired, PAY_MINTS, type BuyResult, type BuyStep, type Quote, type StopReason } from '@/src/buy/buy'
import { BuyFailed, BuySuccess, BuyUnsure } from '@/src/buy/outcome'
import { REFRESH_MS, useBalances, useQuote, useSettled } from '@/src/buy/use-quote'
import { Banner, Button, HoldButton, Screen, Segmented, Skeleton, TokenIcon } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { links } from '@/src/links'
import { BackButton } from '@/src/nav/back-button'
import { buyer } from '@/src/services'
import { useApp } from '@/src/state/app-store'
import { useNow } from '@/src/state/use-now'
import { waitForForeground } from '@/src/wallet/foreground'
import { colors, elevation, radius, spacing, touch } from '@/src/theme/tokens'
import { fonts, numeric, typography } from '@/src/theme/typography'
import { readMint, tokenLabel } from '@/src/token/mint'
import { TokenNotFound } from '@/src/token/not-found'
import { useToken } from '@/src/token/use-token'

const PAY_TOKENS = ['SOL', 'USDC', 'SKR'] as const
const STEP_LABEL: Record<BuyStep, string> = { signing: copy.buy.waitingForWallet, sending: copy.buy.sending }
/** Percentage points lost to a thin market before we slow the user down. */
const HIGH_IMPACT = 5

export default function BuyScreen() {
  const mint = readMint(useLocalSearchParams<{ mint: string }>().mint)
  return mint ? <Buy key={mint} mint={mint} /> : <TokenNotFound />
}

function Buy({ mint }: { mint: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const now = useNow()
  const address = useApp((s) => s.session?.address)
  const unsure = useApp((s) => s.unsureBuy)
  const token = useToken(mint)
  const balances = useBalances(address).data

  const [chosenPay, setPay] = useState<PayToken>('SOL')
  const [preset, setPreset] = useState<number | null>(10)
  const [typed, setTyped] = useState('')
  /** The quote on screen when the hold began. Newer ones wait until it ends. */
  const [frozen, setFrozen] = useState<Quote | null>(null)
  const [step, setStep] = useState<BuyStep | null>(null)
  const [result, setResult] = useState<BuyResult | null>(null)
  /** The order of the last try. It is never offered again. */
  const [spent, setSpent] = useState<string | null>(null)

  const payOptions = PAY_TOKENS.filter((p) => canPay(p, mint, balances))
  const payWith = payOptions.includes(chosenPay) ? chosenPay : payOptions[0]!
  const amount = preset === null ? parseUsd(typed) : { usd: preset }
  const usd = amount.usd
  const settledUsd = useSettled(usd)
  const settled = usd !== null && usd === settledUsd
  const locked = frozen !== null || step !== null

  const quote = useQuote(settled ? { payWith, outputMint: mint, usd } : null, {
    address,
    paused: locked || unsure !== null || result?.status === 'success' || result?.status === 'failed',
  })
  // Leaving now would hide how the buy ends.
  usePreventRemove(step !== null)

  const label = tokenLabel(mint, token.data?.token.symbol)

  function backToQuote() {
    setResult(null)
    void quote.refetch()
  }

  if (step === null && result?.status === 'success') {
    return <BuySuccess label={label} outAmount={result.outAmount} signature={result.signature} />
  }
  if (step === null && result?.status === 'failed') {
    return <BuyFailed message={result.message} onRetry={backToQuote} signature={result.signature} />
  }
  if (step === null && unsure) return <BuyUnsure buy={unsure} />

  const shown = frozen ?? (settled ? quote.data : undefined)
  const order = shown?.order
  // The clock on screen ticks once a second, so a new quote can be a little ahead of it.
  const old = shown !== undefined && (shown.order.requestId === spent || isExpired(shown, Math.max(now, shown.at)))

  async function buy(held: Quote) {
    if (address === undefined || usd === null) return
    Keyboard.dismiss()
    setResult(null)
    setStep('signing')
    setSpent(held.order.requestId)
    const outcome = await buyer.buy({
      quote: held,
      pick: { payWith, outputMint: mint, usd },
      symbol: token.data?.token.symbol ?? null,
      address,
      onStep: setStep,
    })
    setStep(null)
    setResult(outcome)
    if (outcome.status === 'stopped') {
      // Android blocks the network until we are back in front.
      void waitForForeground().then(() => quote.refetch())
      return
    }
    const { Success, Error, Warning } = Haptics.NotificationFeedbackType
    const feel = { success: Success, failed: Error, unknown: Warning }[outcome.status]
    Haptics.notificationAsync(feel).catch(() => undefined)
    for (const queryKey of [['heat'], ['balances'], ['coins'], ['token', mint]]) void queryClient.invalidateQueries({ queryKey })
  }

  function change(action: () => void) {
    if (locked) return
    setResult(null)
    action()
  }

  const signIn = () => router.push({ pathname: '/connect', params: { buy: mint } })

  function actions() {
    if (step) {
      return (
        <>
          {step === 'sending' ? <Text style={styles.note}>{copy.buy.keepOpen}</Text> : null}
          <Button label={STEP_LABEL[step]} loading onPress={() => undefined} />
        </>
      )
    }
    if (address === undefined) return <Button label={copy.connect.button} onPress={signIn} />
    if (amount.usd === null) return null
    if (quote.error && !frozen) {
      return (
        <Banner
          action={{ label: copy.common.tryAgain, onPress: () => void quote.refetch() }}
          message={quote.error.message}
          tone="caution"
        />
      )
    }
    const loading = <Button label={copy.buy.loadingQuote} loading onPress={() => undefined} />
    if (!shown || !order) return loading
    if (order.problem || !order.transaction) {
      if (quote.isFetching) return loading
      const again = { label: copy.common.tryAgain, onPress: () => void quote.refetch() }
      return <Banner action={again} message={order.problem?.message ?? copy.buy.noQuote} tone="caution" />
    }
    if (old) return loading
    if (token.isPending) return <Button label={copy.buy.checking} loading onPress={() => undefined} />

    const price = formatUsd(amount.usd)
    const warning = reasonsToWait(order, token.data?.safety)
    return (
      <HoldButton
        confirm={{ question: copy.buy.confirmQuestion(price, label), yes: copy.buy.confirmYes(price) }}
        key={`${payWith}:${price}:${warning}`}
        label={warning ? copy.buy.anyway(price) : copy.buy.hold(price)}
        onComplete={() => void buy(shown)}
        onHoldChange={(holding) => setFrozen(holding ? shown : null)}
        warning={warning}
      />
    )
  }

  const seconds = shown ? Math.ceil((shown.at + REFRESH_MS - now) / 1000) : 0

  return (
    <Screen actions={actions()}>
      <BackButton disabled={step !== null} />
      <View style={styles.head}>
        <TokenIcon image={token.data?.token.image ?? null} label={label} mint={mint} on="paper" size={52} />
        <View style={styles.words}>
          <Text accessibilityRole="header" numberOfLines={2} style={styles.title}>
            {copy.buy.title(label)}
          </Text>
          {token.data?.token.price == null ? null : (
            <Text style={styles.price}>{formatPrice(token.data.token.price)}</Text>
          )}
        </View>
      </View>
      {address === undefined ? <Banner message={copy.buy.connect} /> : null}
      {result?.status === 'stopped' ? (
        <Banner
          action={wayForward(result.reason, signIn)}
          message={result.message}
          tone={result.reason === 'cancelled' ? 'info' : 'caution'}
        />
      ) : null}

      <Text style={styles.section}>{copy.buy.payWith}</Text>
      <View style={styles.pays}>
        {payOptions.map((p) => {
          const selected = payWith === p
          const balance = balanceOf(p, balances)
          return (
            <Pressable
              accessibilityLabel={[p, balance].filter(Boolean).join(' ')}
              accessibilityRole="button"
              accessibilityState={{ disabled: step !== null, selected }}
              disabled={step !== null}
              key={p}
              onPress={() => change(() => setPay(p))}
              style={[styles.pay, selected && styles.picked]}
            >
              <Text style={styles.symbol}>{p}</Text>
              <Text numberOfLines={1} style={styles.balance}>
                {balance === null ? ' ' : copy.buy.have(balance)}
              </Text>
            </Pressable>
          )
        })}
      </View>

      <Text style={styles.section}>{copy.buy.howMuch}</Text>
      {preset === null ? (
        <TextInput
          accessibilityLabel={copy.buy.customLabel}
          autoFocus
          editable={step === null}
          keyboardType="decimal-pad"
          maxLength={7}
          onChangeText={(text) => change(() => setTyped(text))}
          placeholder="$"
          placeholderTextColor={colors.ink2}
          style={[styles.amount, styles.input]}
          value={typed}
        />
      ) : (
        <Text style={styles.amount}>{formatUsd(preset)}</Text>
      )}
      <Segmented<number | 'custom'>
        disabled={step !== null}
        even
        onChange={(picked) => change(() => setPreset(picked === 'custom' ? null : picked))}
        options={[
          ...PRESETS.map((p) => ({ value: p, label: formatUsd(p) })),
          { value: 'custom', label: copy.buy.custom },
        ]}
        value={preset ?? 'custom'}
      />
      {amount.error && amount.error !== 'empty' ? (
        <Banner message={copy.buy.amount[amount.error]} tone="caution" />
      ) : null}

      {address !== undefined && usd !== null ? (
        <View style={styles.card}>
          {order && !old ? (
            <QuoteRows label={label} order={order} />
          ) : quote.error || order?.problem ? null : (
            <QuoteLoading />
          )}
          <Text style={styles.note}>{copy.buy.route}</Text>
          <Text style={styles.note}>{copy.buy.source}</Text>
          {order && !old && !order.problem && !locked && !quote.error ? (
            <Text style={styles.note}>
              {seconds > 0 ? copy.buy.nextPrice(Math.min(seconds, REFRESH_MS / 1000)) : copy.buy.newPrice}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Screen>
  )
}

/** A row without a value is left out. */
function QuoteRows({ order, label }: { order: Order; label: string }) {
  const { approx } = copy.buy
  const fee = order.feeUsd
  return (
    <>
      <Row name={copy.buy.youPay} value={`${formatAmount(order.in.amount)} ${order.in.symbol}`} />
      <Row name={copy.buy.youGet} value={approx(`${formatAmount(order.out.amount)} ${label}`)} />
      {order.priceImpactPct === null ? null : <Row name={copy.buy.impact} value={formatPct(order.priceImpactPct)} />}
      {fee === null ? null : (
        // Rounded up, so the fee is never shown as less than it is.
        <Row
          name={copy.buy.fees}
          value={fee < 0.01 ? copy.buy.feesTiny : approx(`$${(Math.ceil(fee * 100) / 100).toFixed(2)}`)}
        />
      )}
    </>
  )
}

function Row({ name, value }: { name: string; value: string }) {
  return (
    <View accessible style={styles.row}>
      <Text style={styles.name}>{name}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  )
}

function QuoteLoading() {
  return (
    <View accessibilityLabel={copy.buy.loadingQuote} accessibilityRole="progressbar" accessible style={styles.loading}>
      <Skeleton width="80%" />
      <Skeleton width="60%" />
    </View>
  )
}

/** Why this buy needs a longer hold, or null. */
function reasonsToWait(
  order: Order,
  safety: { verdict: 'healthy' | 'careful' | 'red'; checks: readonly unknown[] } | undefined,
): string | null {
  const reasons: string[] = []
  if (!safety?.checks.length) reasons.push(copy.buy.unchecked)
  else if (safety.verdict === 'red') reasons.push(copy.buy.redFlags)
  // Below zero is worse than the market price.
  const impact = -(order.priceImpactPct ?? 0)
  if (impact >= HIGH_IMPACT) reasons.push(copy.buy.highImpact(formatPct(impact)))
  return reasons.join(' ') || null
}

/** SKR only when there is some. And nobody can pay with the token they are buying. */
function canPay(pay: PayToken, mint: string, balances: Balances | undefined): boolean {
  return PAY_MINTS[pay] !== mint && (pay !== 'SKR' || Number(balances?.skr.amount ?? 0) > 0)
}

function balanceOf(pay: PayToken, balances: Balances | undefined): string | null {
  const amount = balances?.[pay.toLowerCase() as Lowercase<PayToken>].amount
  return amount ? formatAmount(amount) : null
}

function wayForward(reason: StopReason, signIn: () => void) {
  if (reason === 'wrong-account') return { label: copy.buy.signInAgain, onPress: signIn }
  if (reason === 'no-wallet') {
    return { label: copy.connect.getWallet, onPress: () => void Linking.openURL(links.phantom).catch(() => undefined) }
  }
  return undefined
}

const styles = StyleSheet.create({
  head: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  words: { flex: 1 },
  title: { ...typography.heading, color: colors.ink },
  price: { ...numeric('body'), color: colors.ink2 },
  pays: { flexDirection: 'row', gap: spacing.sm },
  pay: {
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
    borderRadius: radius.button,
    borderWidth: 2,
    flex: 1,
    minHeight: touch.button,
    padding: spacing.md,
  },
  picked: { borderColor: colors.ink },
  symbol: { ...typography.headline, color: colors.ink },
  balance: { ...typography.caption, color: colors.ink2 },
  section: { ...typography.headline, color: colors.ink, marginTop: spacing.sm },
  amount: { color: colors.ink, fontFamily: fonts.mono, fontSize: 56, lineHeight: 72, textAlign: 'center' },
  input: { borderBottomColor: colors.ink2, borderBottomWidth: 1, lineHeight: undefined, minHeight: touch.button },
  card: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  row: { columnGap: spacing.md, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  name: { ...typography.body, color: colors.ink2 },
  value: { ...numeric('body'), color: colors.ink, flexShrink: 1 },
  loading: { gap: spacing.sm },
  note: { ...typography.caption, color: colors.ink2, textAlign: 'left' },
})
