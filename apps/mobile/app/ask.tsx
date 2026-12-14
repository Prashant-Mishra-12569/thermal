import Clipboard from '@react-native-clipboard/clipboard'
import { useQuery } from '@tanstack/react-query'
import { cluesToText, findClues, hasClues } from '@thermal/shared/ask'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { AskedCoin } from '@/src/api/schemas'
import { Banner, Button, Chevron, Screen, TokenIcon } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { MOST, People } from '@/src/crowd/people'
import { crowdLine } from '@/src/crowd/words'
import { BackButton } from '@/src/nav/back-button'
import { api } from '@/src/services'
import { colors, radius, spacing, touch, withAlpha } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { tokenLabel } from '@/src/token/mint'

/**
 * Where a shared post, a selected text or a pasted link ends up. Only the parts that can lead to a coin leave the
 * phone, never the message around them.
 */
export default function Ask() {
  const router = useRouter()
  const params = useLocalSearchParams<{ text?: string }>()
  const shared = typeof params.text === 'string' ? params.text : ''
  const [typed, setTyped] = useState('')
  const [question, setQuestion] = useState(shared)
  const [notice, setNotice] = useState<string | null>(null)

  // The screen may already be open when the next post is shared.
  const [seen, setSeen] = useState(shared)
  if (shared !== seen) {
    setSeen(shared)
    setQuestion(shared)
  }

  const found = findClues(question)
  const clues = hasClues(found) ? cluesToText(found).slice(0, 2000) : ''
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['ask', clues],
    queryFn: () => api.ask(clues),
    enabled: clues !== '',
    staleTime: 60_000,
  })

  // One coin, and no doubt which: straight to the answer.
  const only = data?.coins.length === 1 && (!data.byName || data.coins[0]!.sameName === 1) ? data.coins[0]!.mint : null
  useEffect(() => {
    if (only) router.replace({ pathname: '/token/[mint]', params: { mint: only } })
  }, [only, router])

  const ask = (text: string) => {
    Keyboard.dismiss()
    setNotice(null)
    // A bare name is fine to type. In a shared message only "$NAME" counts.
    const name = /^\s*([a-z][a-z0-9]{1,11})\s*$/i.exec(text)
    setQuestion(name ? `$${name[1]}` : text)
  }
  const paste = async () => {
    const text = (await Clipboard.getString()).trim()
    if (!text) return setNotice(copy.ask.empty)
    setTyped(text.slice(0, 300))
    ask(text)
  }

  const waiting = isFetching || only !== null
  const nothing = question !== '' && !waiting && !error && (clues === '' || data?.coins.length === 0)

  return (
    <Screen>
      <BackButton />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.ask.title}
      </Text>
      {waiting ? (
        <View accessibilityLiveRegion="polite" style={styles.waiting}>
          <Text style={styles.lead}>{copy.ask.asking}</Text>
          <People asking gone={0} holding={0} seed="ask" size={MOST} />
        </View>
      ) : (
        <>
          <Text style={styles.lead}>{copy.ask.body}</Text>
          <View style={styles.field}>
            <TextInput
              accessibilityLabel={copy.ask.placeholder}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={2000}
              onChangeText={setTyped}
              onSubmitEditing={() => ask(typed)}
              placeholder={copy.ask.placeholder}
              placeholderTextColor={colors.ink2}
              returnKeyType="search"
              style={styles.input}
              value={typed}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => void paste()}
              style={({ pressed }) => [styles.paste, pressed && styles.pressed]}
            >
              <Text style={styles.pasteLabel}>{copy.ask.paste}</Text>
            </Pressable>
          </View>
          {typed.trim() ? <Button label={copy.ask.ask} onPress={() => ask(typed)} /> : null}
        </>
      )}
      {notice ? <Banner message={notice} /> : null}
      {error && !waiting ? (
        <Banner
          action={{ label: copy.common.tryAgain, onPress: () => void refetch() }}
          message={error.message}
          tone="caution"
        />
      ) : null}
      {nothing ? (
        <View accessibilityLiveRegion="polite" style={styles.section}>
          <Text style={styles.heading}>{copy.ask.nothing.title}</Text>
          <Text style={styles.body}>{data?.readPost ? copy.ask.nothing.post : copy.ask.nothing.body}</Text>
        </View>
      ) : null}
      {data && data.coins.length > 0 && !waiting ? <Choice coins={data.coins} byName={data.byName} /> : null}
      {!waiting && !data ? (
        <View style={styles.tip}>
          <Text style={styles.tipTitle}>{copy.ask.tip.title}</Text>
          <Text style={styles.body}>{copy.ask.tip.body}</Text>
        </View>
      ) : null}
    </Screen>
  )
}

/** More than one coin. With copies around, real buyers decide the order, and the warning comes first. */
function Choice({ coins, byName }: { coins: readonly AskedCoin[]; byName: boolean }) {
  const router = useRouter()
  const copied = byName ? coins.find((c) => c.sameName > 1) : undefined
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.heading}>
        {copied ? copy.ask.copies.title(copied.sameName, copied.symbol ?? '') : copy.ask.several}
      </Text>
      {copied ? <Text style={styles.body}>{copy.ask.copies.body}</Text> : null}
      {coins.map((coin) => {
        const label = tokenLabel(coin.mint, coin.symbol)
        const bought = (coin.crowd?.buyers ?? 0) > 0
        const sign =
          byName && coin.sameName > 1 ? (bought ? copy.ask.best : coin.listed ? copy.ask.listed : copy.ask.copy) : null
        return (
          <Pressable
            accessibilityRole="button"
            key={coin.mint}
            onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: coin.mint } })}
            style={({ pressed }) => [styles.row, bought && styles.real, pressed && styles.pressed]}
          >
            <TokenIcon heat={bought ? 0.9 : undefined} image={coin.image} label={label} mint={coin.mint} size={48} />
            <View style={styles.words}>
              <Text style={styles.name}>{label}</Text>
              <Text style={styles.small}>{`${coin.mint.slice(0, 4)}…${coin.mint.slice(-4)}`}</Text>
              <Text style={styles.small}>{[sign, crowdLine(coin.crowd)].filter(Boolean).join(' · ')}</Text>
            </View>
            <Chevron />
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  lead: { ...typography.lead, color: colors.ink2 },
  heading: { ...typography.heading, color: colors.ink },
  body: { ...typography.body, color: colors.ink2 },
  waiting: { gap: spacing.xxl, marginTop: spacing.sm },
  section: { gap: spacing.sm, marginTop: spacing.lg },
  field: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
    borderRadius: radius.button,
    borderWidth: 1,
    flexDirection: 'row',
    marginTop: spacing.sm,
    paddingLeft: spacing.lg,
  },
  input: { ...typography.lead, color: colors.ink, flex: 1, minHeight: touch.button },
  paste: { justifyContent: 'center', minHeight: touch.min, paddingHorizontal: spacing.lg },
  pasteLabel: { ...typography.headline, color: colors.ink },
  row: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.hairline,
    borderRadius: radius.card,
    borderWidth: 1.5,
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
  },
  real: { borderColor: colors.heat3 },
  pressed: { opacity: 0.6 },
  words: { flex: 1 },
  name: { ...typography.headline, color: colors.ink },
  small: { ...typography.caption, color: colors.ink2 },
  tip: {
    backgroundColor: withAlpha('heat1', 0.22),
    borderRadius: radius.card,
    gap: spacing.xs,
    marginTop: spacing.xl,
    padding: spacing.lg,
  },
  tipTitle: { ...typography.headline, color: colors.ink },
})
