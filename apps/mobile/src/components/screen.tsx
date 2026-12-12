import type { ReactNode } from 'react'
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { colors, screenPadding, spacing } from '@/src/theme/tokens'

/** Paper background, scrollable content, actions pinned within thumb reach. */
export function Screen({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {actions ? <View style={styles.actions}>{actions}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.paper, flex: 1 },
  fill: { flex: 1 },
  content: { flexGrow: 1, gap: spacing.md, paddingHorizontal: screenPadding, paddingVertical: spacing.xxl },
  actions: { gap: spacing.sm, paddingBottom: spacing.lg, paddingHorizontal: screenPadding, paddingTop: spacing.sm },
})
