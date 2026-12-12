import { StyleSheet, Text, View } from 'react-native'
import { copy } from '@/src/copy/strings'
import { radius, spacing, colors, withAlpha } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { ToneIcon } from './tone-icon'

export type Verdict = keyof typeof copy.safety.verdict

const TONES = { healthy: 'safe', careful: 'caution', red: 'risk' } as const satisfies Record<Verdict, string>

/** The safety verdict, as an icon and words so it never depends on colour alone. */
export function Pill({ verdict, testID }: { verdict: Verdict; testID?: string }) {
  const tone = TONES[verdict]
  const words = copy.safety.verdict[verdict]
  return (
    <View
      accessible
      accessibilityLabel={copy.safety.verdictLabel(words)}
      style={[styles.pill, { backgroundColor: withAlpha(tone, 0.14) }]}
      testID={testID}
    >
      <ToneIcon tone={tone} />
      <Text style={styles.label}>{words}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  pill: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: radius.chip,
    flexDirection: 'row',
    gap: spacing.xs,
    paddingLeft: spacing.xs,
    paddingRight: spacing.md,
    paddingVertical: spacing.xs,
  },
  label: { ...typography.caption, color: colors.ink, flexShrink: 1 },
})
