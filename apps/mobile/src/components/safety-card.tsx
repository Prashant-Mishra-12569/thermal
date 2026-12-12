import { StyleSheet, Text, View } from 'react-native'
import type { SafetyCheck, TokenBundle } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { colors, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { SafetyHexagon, SideGlyph } from './safety/hexagon'
import { sideLevels, sideOf, sortChecks, summary } from './safety/sides'

export interface SafetyCardProps extends Pick<TokenBundle['safety'], 'verdict' | 'checks' | 'someUnavailable'> {
  /** The token's symbol. */
  label: string
}

/** The verdict as a picture and a sentence, then what to know before buying, then everything that is fine. */
export function SafetyCard({ verdict, checks, someUnavailable, label }: SafetyCardProps) {
  const { problems, fine } = sortChecks(checks)
  return (
    <View style={styles.section}>
      <SafetyHexagon levels={sideLevels(checks)} />
      <View style={styles.verdict}>
        <Text accessibilityRole="header" style={styles.title}>
          {copy.safety.verdict[verdict]}
        </Text>
        <Text style={styles.summary}>{summary(verdict, checks, label)}</Text>
      </View>
      {problems.map((check) => (
        <Problem check={check} key={check.id} />
      ))}
      {fine.length ? (
        <View style={styles.facts}>
          {fine.map((check) => (
            <Fact check={check} key={check.id} />
          ))}
        </View>
      ) : null}
      <Text style={styles.note}>
        {someUnavailable && checks.length ? `${copy.safety.someUnavailable}. ` : ''}
        {copy.safety.footer}
      </Text>
    </View>
  )
}

function Problem({ check }: { check: SafetyCheck }) {
  const level = check.level === 'risk' ? 'risk' : 'warn'
  return (
    <View
      accessibilityLabel={[`${copy.safety.level[level]}: ${check.text}`, check.why].filter(Boolean).join('. ')}
      accessible
      style={styles.problem}
    >
      <SideGlyph level={level} side={sideOf(check.id)} />
      <View style={styles.words}>
        <Text style={styles.finding}>{check.text}</Text>
        {check.why ? <Text style={styles.why}>{check.why}</Text> : null}
      </View>
    </View>
  )
}

/** A question and its answer. An older server only sends the sentence. */
function Fact({ check }: { check: SafetyCheck }) {
  const { label, value, text } = check
  if (!label || !value) return <Text style={styles.why}>{text}</Text>
  return (
    <View accessibilityLabel={`${label} ${value}`} accessible style={styles.fact}>
      <Text style={styles.question}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  section: { paddingTop: spacing.sm },
  verdict: { alignItems: 'center', gap: spacing.xs, paddingBottom: spacing.xxl },
  title: { ...typography.display, color: colors.ink, textAlign: 'center' },
  summary: { ...typography.lead, color: colors.ink2, textAlign: 'center' },
  problem: {
    borderTopColor: colors.hairline,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    paddingVertical: spacing.lg,
  },
  words: { flex: 1, gap: 2 },
  finding: { ...typography.headline, color: colors.ink },
  why: { ...typography.body, color: colors.ink2 },
  facts: { borderTopColor: colors.hairline, borderTopWidth: 1, gap: spacing.md, paddingTop: spacing.lg },
  // Wraps when the text is large, so question and answer never squeeze each other.
  fact: { columnGap: spacing.lg, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  question: { ...typography.body, color: colors.ink2 },
  value: { ...typography.headline, color: colors.ink, fontSize: 15, lineHeight: 21 },
  note: { ...typography.caption, color: colors.ink2, paddingTop: spacing.xl },
})
