import type { ReactNode } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { colors, screenPadding, spacing } from '@/src/theme/tokens'

/** Paper background, scrollable content, actions pinned within thumb reach. */
export function Screen({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.paper, flex: 1 },
  content: { flexGrow: 1, gap: spacing.md, paddingHorizontal: screenPadding, paddingVertical: spacing.xxl },
  actions: { gap: spacing.sm, paddingBottom: spacing.lg, paddingHorizontal: screenPadding, paddingTop: spacing.sm },
})
