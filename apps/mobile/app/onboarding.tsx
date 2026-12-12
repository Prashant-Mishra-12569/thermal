import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { FlatList, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button, HexCluster } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { useApp } from '@/src/state/app-store'
import { colors, screenPadding, spacing } from '@/src/theme/tokens'
import { fonts, typography } from '@/src/theme/typography'

const slides = copy.onboarding.slides

export default function Onboarding() {
  const router = useRouter()
  const { width } = useWindowDimensions()
  const list = useRef<FlatList>(null)
  const [page, setPage] = useState(0)

  const finish = () => {
    useApp.getState().finishOnboarding()
    router.replace('/location')
  }
  const next = () => {
    if (page === slides.length - 1) return finish()
    list.current?.scrollToIndex({ index: page + 1 })
    setPage(page + 1)
  }

  return (
    <SafeAreaView style={styles.screen}>
      <FlatList
        data={slides}
        getItemLayout={(_, index) => ({ index, length: width, offset: width * index })}
        horizontal
        keyExtractor={(slide) => slide.emphasis}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        pagingEnabled
        ref={list}
        renderItem={({ item, index }) => (
          <View style={[styles.slide, { width }]}>
            <HexCluster variant={index as 0 | 1 | 2} />
            <Text accessibilityRole="header" style={styles.title}>
              {item.lead} <Text style={styles.emphasis}>{item.emphasis}</Text>
            </Text>
            <Text style={styles.body}>{item.body}</Text>
          </View>
        )}
        showsHorizontalScrollIndicator={false}
      />
      <View accessibilityLabel={`${page + 1} / ${slides.length}`} accessible style={styles.dots}>
        {slides.map((slide, i) => (
          <View key={slide.emphasis} style={[styles.dot, i === page && styles.current]} />
        ))}
      </View>
      <View style={styles.actions}>
        <Button label={copy.common.continue} onPress={next} />
        <Button label={copy.common.skip} onPress={finish} variant="text" />
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.paper, flex: 1 },
  slide: { gap: spacing.lg, justifyContent: 'center', paddingHorizontal: screenPadding },
  title: { ...typography.display, color: colors.ink, marginTop: spacing.xxl },
  emphasis: { fontFamily: fonts.displayItalic },
  body: { ...typography.lead, color: colors.ink2 },
  dots: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'center', paddingVertical: spacing.lg },
  dot: { backgroundColor: colors.hairline, borderRadius: 4, height: 8, width: 8 },
  current: { backgroundColor: colors.ink, width: 24 },
  actions: { gap: spacing.xs, paddingBottom: spacing.sm, paddingHorizontal: screenPadding },
})
