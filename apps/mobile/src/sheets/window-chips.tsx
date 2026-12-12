import { StyleSheet, View } from 'react-native'
import { Chip } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { useApp } from '@/src/state/app-store'
import { spacing } from '@/src/theme/tokens'

const WINDOWS = ['1h', '24h', '7d'] as const

/** How far back the map looks. */
export function WindowChips() {
  const window = useApp((s) => s.window)
  const setWindow = useApp((s) => s.setWindow)
  return (
    <View style={styles.chips}>
      {WINDOWS.map((w) => (
        <Chip
          accessibilityLabel={copy.heat.windowLabel[w]}
          key={w}
          label={w}
          onPress={() => setWindow(w)}
          selected={window === w}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  chips: { alignItems: 'center', columnGap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap' },
})
