import { Pressable, Share, StyleSheet, Text, View } from 'react-native'
import type { Crowd } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { links } from '@/src/links'
import { colors, elevation, radius, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { MOST, People } from './people'
import { crowdAnswer, paidLine } from './words'

export interface CrowdCardProps {
  crowd: Crowd
  mint: string
  label: string
  price: number | null
}

/** The one answer nobody else has: did real people buy this, and did they keep it? */
export function CrowdCard({ crowd, mint, label, price }: CrowdCardProps) {
  const { headline, still } = crowdAnswer(crowd, label)
  const buyers = crowd.buyers ?? 0
  const holding =
    typeof crowd.holding === 'number' ? Math.min(crowd.holding, buyers) : crowd.holding === 'few' ? 0 : buyers
  const today = [
    crowd.boughtToday === null ? null : copy.crowd.boughtToday(crowd.boughtToday),
    crowd.soldToday === null ? null : copy.crowd.soldToday(crowd.soldToday),
  ].filter(Boolean)
  const paid = paidLine(crowd.paid, price)
  const size = crowd.source === 'seeker-sample' && crowd.size ? crowd.size : null

  const share = () =>
    void Share.share({ message: [headline, still, copy.crowd.link(links.coin(mint))].filter(Boolean).join(' ') }).catch(
      () => undefined,
    )

  return (
    <View style={styles.card}>
      <View accessible style={styles.answer}>
        <Text accessibilityRole="header" style={styles.headline}>
          {headline}
        </Text>
        {still ? <Text style={styles.still}>{still}</Text> : null}
      </View>
      {size ? <People gone={buyers - holding} holding={holding} seed={mint} size={Math.min(size, MOST)} /> : null}
      {today.length ? <Text style={styles.today}>{today.join(' · ')}</Text> : null}
      {paid ? <Text style={styles.body}>{paid}</Text> : null}
      <Text style={styles.note}>
        {crowd.buyers === null
          ? copy.crowd.rule
          : crowd.source === 'seeker-sample'
            ? copy.crowd.sample
            : copy.crowd.rule}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={share}
        style={({ pressed }) => [styles.share, pressed && styles.pressed]}
      >
        <Text style={styles.shareLabel}>{copy.crowd.share}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    ...elevation.card,
    backgroundColor: colors.surface,
    borderRadius: radius.sheet,
    gap: spacing.md,
    padding: spacing.xl,
    paddingBottom: spacing.sm,
  },
  answer: { gap: 2 },
  headline: { ...typography.heading, color: colors.ink },
  still: { ...typography.heading, color: colors.ink2 },
  today: { ...typography.headline, color: colors.ink },
  body: { ...typography.body, color: colors.ink },
  note: { ...typography.caption, color: colors.ink2 },
  share: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: touch.min },
  shareLabel: { ...typography.headline, color: colors.ink, textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
})
