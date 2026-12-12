import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Svg, { Polygon } from 'react-native-svg'
import { Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { cities } from '@/src/location/cities'
import { BackButton } from '@/src/nav/back-button'
import { useApp } from '@/src/state/app-store'
import { HEX_RATIO, hexPoints } from '@/src/theme/hex-shape'
import { colors, screenPadding } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const GAP = 6
const MAX_TILE = 150

/** Rows of three and two, like a comb. */
const ROWS = (() => {
  const rows: (typeof cities)[] = []
  for (let i = 0; i < cities.length;) {
    const size = rows.length % 2 ? 2 : 3
    rows.push(cities.slice(i, i + size))
    i += size
  }
  return rows
})()

export default function PickCity() {
  const router = useRouter()
  const { width } = useWindowDimensions()
  const here = useApp((s) => (s.area?.source === 'city' ? s.area.name : null))
  const tile = Math.min((width - 2 * screenPadding - 2 * GAP) / 3, MAX_TILE)
  const height = tile / HEX_RATIO

  return (
    <Screen>
      <BackButton />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.city.title}
      </Text>
      <Text style={styles.body}>{copy.city.body}</Text>
      <View style={styles.comb}>
        {ROWS.map((row, i) => (
          <View key={row[0]!.name} style={[styles.row, i > 0 && { marginTop: GAP - height / 4 }]}>
            {row.map(({ name, cell }) => (
              <Pressable
                accessibilityLabel={name}
                accessibilityRole="button"
                accessibilityState={{ selected: name === here }}
                key={name}
                onPress={() => {
                  useApp.getState().setArea({ source: 'city', cell, name })
                  router.dismissTo('/map')
                }}
                style={[styles.tile, { height, width: tile }]}
              >
                {({ pressed }) => {
                  const color = pressed || name === here ? colors.heat2 : colors.surface
                  return (
                    <>
                      <Svg
                        aria-hidden
                        height={height}
                        style={StyleSheet.absoluteFill}
                        viewBox={`0 0 ${tile} ${height}`}
                        width={tile}
                      >
                        <Polygon
                          fill={color}
                          points={hexPoints(tile / 2, height / 2, height / 2 - 5)}
                          stroke={color}
                          strokeLinejoin="round"
                          strokeWidth={10}
                        />
                      </Svg>
                      <Text maxFontSizeMultiplier={1.2} style={styles.name}>
                        {name}
                      </Text>
                    </>
                  )
                }}
              </Pressable>
            ))}
          </View>
        ))}
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  body: { ...typography.lead, color: colors.ink2 },
  comb: { paddingTop: GAP },
  row: { columnGap: GAP, flexDirection: 'row', justifyContent: 'center' },
  tile: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  name: { ...typography.headline, color: colors.ink, fontSize: 15, lineHeight: 19, textAlign: 'center' },
})
