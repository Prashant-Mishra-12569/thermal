import { useQueryClient } from '@tanstack/react-query'
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Linking, StyleSheet, Switch, Text, View } from 'react-native'
import { requestPinWidget } from 'react-native-android-widget'
import type { MePatch } from '@/src/api'
import { Banner, Button, ListCard, ListRow, Nudge, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { refreshWidgets, turnOffAlerts, turnOnAlerts } from '@/src/glance/background'
import { COINS_WIDGET, WIDGET_NAME } from '@/src/glance/widget'
import { links } from '@/src/links'
import { forgetTiles } from '@/src/map/forget-tiles'
import { BackButton } from '@/src/nav/back-button'
import { api, tokens, wallet } from '@/src/services'
import { AreaSize } from '@/src/settings/area-size'
import { Badge } from '@/src/settings/badge'
import { SkrFlair } from '@/src/settings/skr-flair'
import { useApp } from '@/src/state/app-store'
import { useMe } from '@/src/state/use-me'
import { colors, elevation, radius, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export default function Settings() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { session, ghost, skr, area, areaRes, room, alerts, setAlerts, applyMe, signedOut, forgetEverything } = useApp()
  useMe()
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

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

  const toggleAlerts = (next: boolean) =>
    run(async () => {
      if (!next) {
        await turnOffAlerts()
        setAlerts('off')
        return
      }
      const on = await turnOnAlerts(copy.alerts.hello)
      setAlerts(on ? 'on' : 'off')
      if (!on) setNotice(copy.alerts.denied)
    })

  const addWidget = (widgetName: string) =>
    run(async () => {
      // Some home screens do not let an app ask.
      if (!(await requestPinWidget({ widgetName }).catch(() => false))) setNotice(copy.settings.widgetFailed)
    })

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
      // Their coins must not stay on the home screen.
      void refreshWidgets().catch(() => undefined)
      // Balances, quotes, opened tokens and the profile. The map belongs to nobody.
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'heat' && queryKey[0] !== 'trending' })
    })

  const deleteData = () =>
    run(async () => {
      await api.me.delete()
      await wallet.disconnect().catch(() => undefined)
      await turnOffAlerts().catch(() => undefined)
      forgetEverything()
      void refreshWidgets().catch(() => undefined)
      queryClient.clear()
      // The map pictures kept on the phone show where someone has been looking.
      await forgetTiles()
      router.dismissAll()
      router.replace('/location')
    })

  const canAlert = area?.source === 'shared' || room !== null || session !== null
  const short = session ? `${session.address.slice(0, 4)}…${session.address.slice(-4)}` : ''
  return (
    <Screen>
      <BackButton />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.settings.title}
      </Text>
      {notice ? <Banner message={notice} /> : null}
      {session ? (
        <View style={styles.card}>
          <View style={styles.who}>
            <Badge tier={session.tier} />
            <View style={styles.words}>
              <Text style={styles.name}>{copy.welcome[session.tier]}</Text>
              <View style={styles.tier}>
                <Text style={styles.body}>{short}</Text>
                {skr ? <SkrFlair /> : null}
              </View>
            </View>
          </View>
          {session.tier === 'explorer' ? <Text style={styles.body}>{copy.welcome.explorerBody}</Text> : null}
        </View>
      ) : (
        <Nudge {...copy.heat.nudge.wallet} onPress={() => router.push('/connect')} />
      )}
      <ListCard>
        <ListRow
          onPress={() => router.push(area?.source === 'shared' ? '/city' : '/location')}
          title={copy.settings.place}
          value={area?.source === 'shared' ? copy.settings.shared : area?.name}
        />
        {session ? (
          <ListRow
            onPress={() => router.push('/room')}
            title={copy.settings.room}
            value={room?.name ?? copy.settings.noRoom}
          />
        ) : null}
        <ListRow disabled={busy} onPress={() => void addWidget(WIDGET_NAME)} title={copy.settings.widget} />
        {session ? (
          <ListRow disabled={busy} onPress={() => void addWidget(COINS_WIDGET)} title={copy.settings.coinsWidget} />
        ) : null}
      </ListCard>
      <View style={[styles.card, styles.row]}>
        <View style={styles.words}>
          <Text style={styles.headline}>{copy.settings.alerts}</Text>
          <Text style={styles.body}>{canAlert ? copy.settings.alertsBody : copy.settings.alertsNoArea}</Text>
        </View>
        <Switch
          accessibilityLabel={copy.settings.alerts}
          disabled={busy || (!canAlert && alerts !== 'on')}
          onValueChange={(next) => void toggleAlerts(next)}
          thumbColor={colors.surface}
          trackColor={{ false: colors.ink3, true: colors.ink }}
          value={alerts === 'on'}
        />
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
      <ListCard>
        <ListRow onPress={() => void Linking.openURL(links.privacy)} role="link" title={copy.settings.privacy} />
        <ListRow onPress={() => void Linking.openURL(links.terms)} role="link" title={copy.settings.terms} />
        <ListRow onPress={() => void Linking.openURL(links.coingeckoApi)} role="link" title={copy.settings.about} />
      </ListCard>
      {session ? (
        <ListCard>
          <ListRow disabled={busy} onPress={() => void disconnect()} title={copy.settings.disconnect} />
          <ListRow
            disabled={busy || confirming}
            onPress={() => setConfirming(true)}
            title={copy.settings.deleteData}
            tone="danger"
          />
        </ListCard>
      ) : null}
      {session && confirming ? (
        <View style={styles.card}>
          <Text style={styles.body}>{copy.settings.deleteConfirm}</Text>
          <Button label={copy.settings.deleteYes} loading={busy} onPress={() => void deleteData()} variant="danger" />
          <Button label={copy.settings.keep} onPress={() => setConfirming(false)} variant="text" />
        </View>
      ) : null}
      <Text style={styles.caption}>{`Thermal ${Constants.expoConfig?.version ?? ''}`}</Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink, marginBottom: spacing.xs },
  card: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    gap: spacing.md,
    padding: spacing.lg,
  },
  who: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  name: { ...typography.heading, color: colors.ink, fontSize: 26, lineHeight: 30 },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  words: { flex: 1, gap: spacing.xs },
  tier: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.xs },
  headline: { ...typography.headline, color: colors.ink },
  body: { ...typography.body, color: colors.ink2 },
  caption: { ...typography.caption, color: colors.ink2, paddingTop: spacing.sm, textAlign: 'center' },
})
