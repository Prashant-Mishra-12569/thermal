import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text } from 'react-native'
import { Banner, Button, HexCluster, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { getMyCell } from '@/src/location/cell'
import { useApp } from '@/src/state/app-store'
import { colors } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export default function LocationPrimer() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  async function share() {
    setBusy(true)
    setNotice(null)
    const result = await getMyCell({ ask: true })
    setBusy(false)
    if (result.status !== 'ok') {
      setNotice(result.status === 'denied' ? copy.location.denied : copy.location.unavailable)
      return
    }
    useApp.getState().setArea({ source: 'shared', cell: result.cell })
    if (useApp.getState().session) router.dismissTo('/map')
    else router.replace('/connect')
  }

  return (
    <Screen
      actions={
        <>
          <Button
            label={copy.location.share}
            loading={busy}
            loadingLabel={copy.location.finding}
            onPress={() => void share()}
          />
          <Button label={copy.location.pickCity} onPress={() => router.push('/city')} variant="secondary" />
        </>
      }
    >
      <HexCluster variant={2} />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.location.title}
      </Text>
      <Text style={styles.body}>{copy.location.body}</Text>
      {notice ? <Banner message={notice} /> : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  body: { ...typography.lead, color: colors.ink2 },
})
