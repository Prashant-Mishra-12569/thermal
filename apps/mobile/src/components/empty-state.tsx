import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { colors, screenPadding, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export interface EmptyStateProps {
  title: string
  body?: string
  /** Buttons that help the user move on. */
  children?: ReactNode
  testID?: string
}

export function EmptyState({ title, body, children, testID }: EmptyStateProps) {
  return (
    <View style={styles.box} testID={testID}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: screenPadding, paddingVertical: spacing.xxxl },
  title: { ...typography.title, color: colors.ink, textAlign: 'center' },
  body: { ...typography.body, color: colors.ink2, textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.lg },
})
