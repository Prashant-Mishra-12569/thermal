import { useRouter } from 'expo-router'
import { StyleSheet, Text } from 'react-native'
import { Button, Honeycomb, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { useApp } from '@/src/state/app-store'
import { colors, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const BODY = {
  seeker: copy.welcome.seekerBody,
  wallet: copy.welcome.walletBody,
  explorer: copy.welcome.explorerBody,
}

export default function Welcome() {
  const router = useRouter()
  const tier = useApp((s) => s.session?.tier) ?? 'explorer'
  return (
    <Screen actions={<Button label={copy.welcome.showMap} onPress={() => router.dismissTo('/map')} />}>
      <Honeycomb seat={tier} />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.welcome[tier]}
      </Text>
      <Text style={styles.body}>{BODY[tier]}</Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink, marginTop: spacing.xxl },
  body: { ...typography.lead, color: colors.ink2 },
})
