import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { WidgetPreview } from 'react-native-android-widget'
import { Banner, Button, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { glanceNow } from '@/src/glance/background'
import { useAddWidget } from '@/src/glance/use-add-widget'
import { COINS_WIDGET, glanceWidget, HOTTEST_WIDGET, WIDGET_NAME, type WidgetName } from '@/src/glance/widget'
import { BackButton } from '@/src/nav/back-button'
import { colors, screenPadding, spacing } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

const CHOICES = [
  { name: HOTTEST_WIDGET, words: copy.widgets.hottest, small: true },
  { name: WIDGET_NAME, words: copy.widgets.heat, small: false },
  { name: COINS_WIDGET, words: copy.widgets.coins, small: false },
] as const

const SMALL = 156
const WIDEST = 372

/** Every widget as it would look right now, to choose one from. */
export default function Widgets() {
  const { width } = useWindowDimensions()
  const { add, adding, onHome, refused } = useAddWidget()
  const wide = Math.round(Math.min(WIDEST, width - screenPadding * 2))
  return (
    <Screen>
      <BackButton />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.widgets.title}
      </Text>
      <Text style={styles.lead}>{copy.widgets.body}</Text>
      {refused ? <Banner message={copy.widgets.byHand} /> : null}
      {CHOICES.map(({ name, words, small }) => (
        <View key={name} style={styles.choice}>
          <View style={small ? styles.beside : styles.under}>
            <Preview height={SMALL} name={name} width={small ? SMALL : wide} />
            <View style={styles.words}>
              <Text accessibilityRole="header" style={styles.name}>
                {words.name}
              </Text>
              <Text style={styles.body}>{words.body}</Text>
            </View>
          </View>
          {onHome[name] ? <Text style={styles.added}>{copy.widgets.added}</Text> : null}
          <Button
            accessibilityHint={words.name}
            // One at a time, so a second tap cannot add another one.
            disabled={adding !== null && adding !== name}
            label={onHome[name] ? copy.widgets.another : copy.widgets.add}
            loading={adding === name}
            loadingLabel={copy.widgets.adding}
            onPress={() => void add(name)}
            variant={onHome[name] ? 'secondary' : 'primary'}
          />
        </View>
      ))}
    </Screen>
  )
}

/** Drawn by the same code as on the home screen, with the same numbers. */
function Preview({ name, width, height }: { name: WidgetName; width: number; height: number }) {
  const { data = null } = useQuery({ queryKey: ['glance', name], queryFn: () => glanceNow(name), staleTime: 60_000 })
  // The preview draws again whenever this changes, so it may only change with the numbers.
  const [draw, setDraw] = useState(() => ({ data, render: renderer(name, data) }))
  if (draw.data !== data) setDraw({ data, render: renderer(name, data) })
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      <View style={styles.shadow}>
        <WidgetPreview height={height} renderWidget={draw.render} width={width} />
      </View>
    </View>
  )
}

const renderer =
  (name: WidgetName, glance: Awaited<ReturnType<typeof glanceNow>>) => (size: { width: number; height: number }) =>
    glanceWidget(name, { glance, ...size }).light

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  lead: { ...typography.lead, color: colors.ink2 },
  choice: { gap: spacing.md, paddingVertical: spacing.lg },
  shadow: { alignSelf: 'flex-start', borderRadius: 26, boxShadow: '0px 10px 28px rgba(21, 18, 15, 0.14)' },
  beside: { alignItems: 'center', flexDirection: 'row', gap: spacing.lg },
  under: { gap: spacing.md },
  words: { flexShrink: 1, gap: spacing.xs },
  name: { ...typography.heading, color: colors.ink, fontSize: 26, lineHeight: 30 },
  body: { ...typography.body, color: colors.ink2 },
  added: { ...typography.caption, color: colors.ink },
})
