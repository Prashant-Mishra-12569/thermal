import { StyleSheet, Text, View } from 'react-native'
import type { SafetyCheck, TokenBundle } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { colors, elevation, radius, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { ToneIcon, type Tone } from './tone-icon'

const TONES: Record<SafetyCheck['level'], Tone> = { ok: 'safe', warn: 'caution', risk: 'risk', info: 'info' }

/** What we checked, in plain words. A check without data is left out and mentioned at the end. */
export function SafetyCard({ checks, someUnavailable }: Pick<TokenBundle['safety'], 'checks' | 'someUnavailable'>) {
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        {copy.safety.title}
      </Text>
      {checks.length ? (
        checks.map(({ id, level, text }) => (
          <Line
            key={id}
            label={level === 'info' ? text : `${copy.safety.level[level]}: ${text}`}
            text={text}
            tone={TONES[level]}
          />
        ))
      ) : (
        <Line text={copy.safety.noChecks} tone="caution" />
      )}
      {checks.length && someUnavailable ? <Line text={copy.safety.someUnavailable} tone="info" /> : null}
      <Text style={styles.note}>{copy.safety.footer}</Text>
    </View>
  )
}

function Line({ tone, text, label = text }: { tone: Tone; text: string; label?: string }) {
  return (
    <View accessibilityLabel={label} accessible style={styles.line}>
      <ToneIcon tone={tone} />
      <Text style={styles.text}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    gap: spacing.md,
    padding: spacing.lg,
  },
  title: { ...typography.headline, color: colors.ink },
  line: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  text: { ...typography.body, color: colors.ink, flexShrink: 1 },
  note: { ...typography.caption, color: colors.ink2 },
})
