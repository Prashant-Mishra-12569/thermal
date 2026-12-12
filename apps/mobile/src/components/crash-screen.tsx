import { StyleSheet, Text } from 'react-native'
import { copy } from '@/src/copy/strings'
import { colors, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { Button } from './button'
import { HexCluster } from './hex'
import { Screen } from './screen'

/** Shown when a screen breaks. Says it plainly and offers a way on, never the technical error. */
export function CrashScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <Screen actions={<Button label={copy.common.tryAgain} onPress={onRetry} />}>
      <HexCluster variant={2} />
      <Text accessibilityLiveRegion="polite" accessibilityRole="header" style={styles.title}>
        {copy.states.crashTitle}
      </Text>
      <Text style={styles.body}>{copy.states.crashBody}</Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink, marginTop: spacing.xxl },
  body: { ...typography.lead, color: colors.ink2 },
})
