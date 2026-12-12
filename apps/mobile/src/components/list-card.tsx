import { Children, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { colors, elevation, radius, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { Chevron } from './nudge'

/** Rows that belong together, with a thin line between them. */
export function ListCard({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children)
  return (
    <View style={styles.card}>
      {rows.map((row, i) => (
        <View key={i} style={i > 0 && styles.line}>
          {row}
        </View>
      ))}
    </View>
  )
}

export interface ListRowProps {
  title: string
  /** What is set now, at the end of the row. */
  value?: string
  onPress: () => void
  role?: 'button' | 'link'
  tone?: 'plain' | 'danger'
  disabled?: boolean
}

export function ListRow({ title, value, onPress, role = 'button', tone = 'plain', disabled = false }: ListRowProps) {
  return (
    <Pressable
      accessibilityLabel={title}
      accessibilityRole={role}
      accessibilityState={{ disabled }}
      accessibilityValue={value ? { text: value } : undefined}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, (pressed || disabled) && styles.dim]}
    >
      <Text style={[styles.title, tone === 'danger' && styles.danger]}>{title}</Text>
      {value ? (
        <Text numberOfLines={1} style={styles.value}>
          {value}
        </Text>
      ) : null}
      {tone === 'danger' ? null : <Chevron />}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingHorizontal: spacing.lg,
  },
  line: { borderTopColor: colors.hairline, borderTopWidth: 1 },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, minHeight: touch.button },
  dim: { opacity: 0.5 },
  title: { ...typography.headline, color: colors.ink, flexGrow: 1, fontSize: 16 },
  danger: { color: colors.risk },
  value: { ...typography.body, color: colors.ink2, flexShrink: 1 },
})
