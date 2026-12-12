import { useRouter } from 'expo-router'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { Button, Mark, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { links } from '@/src/links'
import { useApp, type UnsureBuy } from '@/src/state/app-store'
import { useNow } from '@/src/state/use-now'
import { colors, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { tokenLabel } from '@/src/token/mint'
import { formatAmount, formatUsd } from './amount'
import { SETTLED_AFTER_MS } from './buy'

const open = (url: string) => void Linking.openURL(url).catch(() => undefined)

/** Only for a buy the server confirmed. */
export function BuySuccess({ signature, outAmount, label }: BuySuccessProps) {
  const router = useRouter()
  return (
    <Screen
      actions={
        <>
          <Button label={copy.token.backToMap} onPress={() => router.dismissTo('/map')} />
          <Button label={copy.buy.solscan} onPress={() => open(links.solscanTx(signature))} variant="secondary" />
        </>
      }
    >
      <Mark size={96} />
      <Title>
        {outAmount === null ? copy.buy.successUnknownAmount : copy.buy.success(formatAmount(outAmount), label)}
      </Title>
    </Screen>
  )
}

interface BuySuccessProps {
  signature: string
  outAmount: string | null
  label: string
}

/** It was sent and did not go through. */
export function BuyFailed({ message, signature, onRetry }: BuyFailedProps) {
  const router = useRouter()
  return (
    <Screen
      actions={
        <>
          <Button label={copy.buy.retry} onPress={onRetry} />
          {signature ? (
            <Button label={copy.buy.solscan} onPress={() => open(links.solscanTx(signature))} variant="secondary" />
          ) : null}
          <Button label={copy.token.backToMap} onPress={() => router.dismissTo('/map')} variant="text" />
        </>
      }
    >
      <Title>{copy.buy.failedTitle}</Title>
      <Text style={styles.body}>{message}</Text>
    </Screen>
  )
}

interface BuyFailedProps {
  message: string
  signature: string | null
  onRetry: () => void
}

/** Stays in the way of a new buy until the old one has settled and the user says they checked it. */
export function BuyUnsure({ buy }: { buy: UnsureBuy }) {
  const router = useRouter()
  const { signature, usd, mint, symbol, at } = buy
  const age = useNow() - at
  // Below zero means the phone's clock was changed, so don't wait on it.
  const wait = age < 0 ? 0 : Math.ceil((SETTLED_AFTER_MS - age) / 1000)
  return (
    <Screen
      actions={
        <>
          {signature ? <Button label={copy.buy.solscanCheck} onPress={() => open(links.solscanTx(signature))} /> : null}
          <Button label={copy.token.backToMap} onPress={() => router.dismissTo('/map')} variant="secondary" />
          {wait > 0 ? (
            <Text style={styles.wait}>{copy.buy.unsureWait(wait)}</Text>
          ) : (
            <Button label={copy.buy.unsureDone} onPress={() => useApp.getState().setUnsureBuy(null)} variant="text" />
          )}
        </>
      }
    >
      <Title>{copy.buy.unsureTitle}</Title>
      <Text style={styles.body}>{copy.buy.unsure(formatUsd(usd), tokenLabel(mint, symbol))}</Text>
      <Text style={styles.body}>{signature ? copy.buy.unsureTx : copy.buy.unsureWallet}</Text>
    </Screen>
  )
}

/** Read aloud when it appears, because it replaces what was on screen. */
function Title({ children }: { children: string }) {
  return (
    <View accessibilityLiveRegion="assertive">
      <Text accessibilityRole="header" style={styles.title}>
        {children}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink, marginTop: spacing.xxl },
  body: { ...typography.lead, color: colors.ink2 },
  wait: { ...typography.body, color: colors.ink2, paddingVertical: spacing.lg, textAlign: 'center' },
})
