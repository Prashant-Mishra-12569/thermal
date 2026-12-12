import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { cities } from '@/src/location/cities'
import { useApp } from '@/src/state/app-store'
import { colors, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

export default function PickCity() {
  const router = useRouter()
  return (
    <Screen>
      <Text accessibilityRole="header" style={styles.title}>
        {copy.city.title}
      </Text>
      <Text style={styles.body}>{copy.city.body}</Text>
      <View>
        {cities.map(({ name, cell }) => (
          <Pressable
            accessibilityRole="button"
            key={name}
            onPress={() => {
              useApp.getState().setArea({ source: 'city', cell, name })
              router.dismissTo('/map')
            }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Text style={styles.name}>{name}</Text>
          </Pressable>
        ))}
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  body: { ...typography.lead, color: colors.ink2 },
  row: {
    borderBottomColor: colors.hairline,
    borderBottomWidth: 1,
    justifyContent: 'center',
    minHeight: touch.button,
  },
  pressed: { opacity: 0.6 },
  name: { ...typography.headline, color: colors.ink },
})
