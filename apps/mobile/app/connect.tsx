import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { Linking, StyleSheet, Text } from 'react-native'
import { Banner, Button, Honeycomb, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { links } from '@/src/links'
import { BackButton } from '@/src/nav/back-button'
import { api, tokens, wallet } from '@/src/services'
import { useApp } from '@/src/state/app-store'
import { readRoomCode } from '@/src/rooms/code'
import { readMint } from '@/src/token/mint'
import { colors, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { signIn, waitForForeground, type SignInStep } from '@/src/wallet'

const STEP_LABEL: Record<SignInStep, string> = {
  preparing: copy.signIn.preparing,
  signing: copy.signIn.waitingForWallet,
  checking: copy.signIn.checking,
}

export default function Connect() {
  const router = useRouter()
  const queryClient = useQueryClient()
  // Set when the user was about to buy this token.
  const params = useLocalSearchParams<{ buy?: string; room?: string }>()
  const buying = readMint(params.buy)
  // Or about to join this room, or to make one.
  const room = params.room === undefined ? null : { code: readRoomCode(params.room) }
  const running = useRef(false)
  const [step, setStep] = useState<SignInStep | null>(null)
  const [notice, setNotice] = useState<{ message: string; noWallet: boolean } | null>(null)

  async function connect() {
    if (running.current) return
    running.current = true
    setNotice(null)
    setStep('preparing')
    const result = await signIn({ wallet, api, tokens, waitForForeground, onStep: setStep })
    running.current = false
    setStep(null)
    if (result.status !== 'signed-in') {
      setNotice({ message: result.message, noWallet: result.status === 'no-wallet' })
      return
    }
    useApp.getState().signedIn({ address: result.address, tier: result.tier })
    // The server remembers ghost mode and area size from before, so show the real settings.
    void api.me.get().then(useApp.getState().applyMe, () => undefined)
    void queryClient.invalidateQueries()
    if (buying) router.dismissTo({ pathname: '/buy/[mint]', params: { mint: buying } })
    else if (room?.code) router.dismissTo({ pathname: '/r/[code]', params: { code: room.code } })
    else if (room) router.dismissTo('/room')
    else router.replace('/welcome')
  }

  return (
    <Screen
      actions={
        <>
          <Button
            label={copy.connect.button}
            loading={step !== null}
            loadingLabel={step ? STEP_LABEL[step] : undefined}
            onPress={() => void connect()}
          />
          <Button
            disabled={step !== null}
            label={buying || room ? copy.connect.notNow : copy.connect.later}
            onPress={() => ((buying || room) && router.canGoBack() ? router.back() : router.dismissTo('/map'))}
            variant="text"
          />
          <Text accessibilityRole="link" onPress={() => void Linking.openURL(links.privacy)} style={styles.legal}>
            {copy.connect.legal}
          </Text>
        </>
      }
    >
      <BackButton disabled={step !== null} />
      <Honeycomb seat="empty" />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.connect.title}
      </Text>
      <Text style={styles.body}>{copy.connect.body}</Text>
      {notice ? (
        <Banner
          action={
            notice.noWallet
              ? { label: copy.connect.getWallet, onPress: () => void Linking.openURL(links.phantom) }
              : undefined
          }
          message={notice.message}
        />
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink, marginTop: spacing.sm },
  body: { ...typography.lead, color: colors.ink2 },
  legal: { ...typography.caption, color: colors.ink2, paddingVertical: spacing.md, textAlign: 'center' },
})
