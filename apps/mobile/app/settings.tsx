import { useQueryClient } from '@tanstack/react-query'
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Linking, StyleSheet, Switch, Text, View } from 'react-native'
import type { MePatch } from '@/src/api'
import { Banner, Button, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { links } from '@/src/links'
import { forgetTiles } from '@/src/map/forget-tiles'
import { api, tokens, wallet } from '@/src/services'
import { AreaSize } from '@/src/settings/area-size'
import { SkrFlair } from '@/src/settings/skr-flair'
import { useApp } from '@/src/state/app-store'
import { useMe } from '@/src/state/use-me'
import { colors, elevation, radius, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export default function Settings() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { session, ghost, skr, area, areaRes, applyMe, signedOut, forgetEverything } = useApp()
  useMe()
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const inCity = area?.source === 'city'

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setNotice(null)
    try {
      await action()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : copy.states.unknownError)
    } finally {
      setBusy(false)
    }
  }

  /** Saves one setting. The server's answer is what the app shows. */
  const save = async (patch: MePatch) => {
    // An older answer that is still on its way must not undo this.
    await queryClient.cancelQueries({ queryKey: ['me'] })
    const me = await api.me.patch(patch)
    queryClient.setQueryData(['me', me.wallet], me)
    applyMe(me)
    void queryClient.invalidateQueries({ queryKey: ['heat'] })
    return me
  }

  const toggleGhost = (next: boolean) =>
    run(async () => {
      if ((await save({ ghost: next })).ghost) setNotice(copy.ghost.toast)
    })

  const pickAreaRes = (next: 6 | 7) => run(async () => void (await save({ areaRes: next })))

  const disconnect = () =>
    run(async () => {
      await wallet.disconnect().catch(() => undefined)
      await tokens.clear()
      signedOut()
      // Balances, quotes, opened tokens and the profile. The map belongs to nobody.
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'heat' && queryKey[0] !== 'trending' })
    })

  const deleteData = () =>
    run(async () => {
      await api.me.delete()
      await wallet.disconnect().catch(() => undefined)
      forgetEverything()
      queryClient.clear()
      // The map pictures kept on the phone show where someone has been looking.
      await forgetTiles()
      router.dismissAll()
      router.replace('/location')
    })

  return (
    <Screen>
      <Text accessibilityRole="header" style={styles.title}>
        {copy.settings.title}
      </Text>
      {notice ? <Banner message={notice} /> : null}
      <View style={styles.card}>
        {session ? (
          <>
            <View style={styles.tier}>
              <Text style={styles.headline}>{copy.welcome[session.tier]}</Text>
              {skr ? <SkrFlair /> : null}
            </View>
            <Text style={styles.body}>{`${session.address.slice(0, 4)}…${session.address.slice(-4)}`}</Text>
            {session.tier === 'explorer' ? <Text style={styles.body}>{copy.welcome.explorerBody}</Text> : null}
          </>
        ) : (
          <>
            <Text style={styles.body}>{copy.settings.signedOut}</Text>
            <Button label={copy.connect.button} onPress={() => router.push('/connect')} />
          </>
        )}
      </View>
      {session ? (
        <View style={[styles.card, styles.row]}>
          <View style={styles.words}>
            <Text style={styles.headline}>{copy.settings.ghost}</Text>
            <Text style={styles.body}>{ghost ? copy.ghost.on : copy.settings.ghostBody}</Text>
          </View>
          <Switch
            accessibilityLabel={copy.settings.ghost}
            disabled={busy}
            onValueChange={(next) => void toggleGhost(next)}
            thumbColor={colors.surface}
            trackColor={{ false: colors.ink3, true: colors.ink }}
            value={ghost}
          />
        </View>
      ) : null}
      {session ? (
        <View style={styles.card}>
          <AreaSize disabled={busy} onPick={(next) => void pickAreaRes(next)} value={areaRes} />
        </View>
      ) : null}
      <Button
        label={inCity ? copy.heat.shareArea : copy.settings.changeCity}
        onPress={() => router.push(inCity ? '/location' : '/city')}
        variant="secondary"
      />
      {session ? (
        <Button
          disabled={busy}
          label={copy.settings.disconnect}
          onPress={() => void disconnect()}
          variant="secondary"
        />
      ) : null}
      {session && !confirming ? (
        <Button label={copy.settings.deleteData} onPress={() => setConfirming(true)} variant="text" />
      ) : null}
      {session && confirming ? (
        <View style={styles.card}>
          <Text style={styles.body}>{copy.settings.deleteConfirm}</Text>
          <Button label={copy.settings.deleteYes} loading={busy} onPress={() => void deleteData()} variant="danger" />
          <Button label={copy.settings.keep} onPress={() => setConfirming(false)} variant="text" />
        </View>
      ) : null}
      <Text accessibilityRole="link" onPress={() => void Linking.openURL(links.privacy)} style={styles.link}>
        {copy.settings.privacy}
      </Text>
      <Text accessibilityRole="link" onPress={() => void Linking.openURL(links.coingeckoApi)} style={styles.link}>
        {copy.settings.about}
      </Text>
      <Text style={styles.caption}>{`Thermal ${Constants.expoConfig?.version ?? ''}`}</Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  card: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    gap: spacing.sm,
    padding: spacing.lg,
  },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  words: { flex: 1, gap: spacing.xs },
  tier: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.xs },
  headline: { ...typography.headline, color: colors.ink },
  body: { ...typography.body, color: colors.ink2 },
  link: { ...typography.body, color: colors.ink, paddingVertical: spacing.md, textDecorationLine: 'underline' },
  caption: { ...typography.caption, color: colors.ink2 },
})
