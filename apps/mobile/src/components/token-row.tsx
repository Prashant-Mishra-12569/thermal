import { Image } from 'expo-image'
import { StyleSheet, Text, View } from 'react-native'
import { formatPct, formatPrice } from '@thermal/shared/format'
import { colors, radius, spacing } from '@/src/theme/tokens'
import { numeric, typography } from '@/src/theme/typography'

export interface TokenRowProps {
  mint: string
  symbol: string | null
  name: string | null
  image: string | null
  price: number | null
  change24h: number | null
  detail?: string
}

/** A value we don't have is left out, never filled in. */
export function TokenRow({ mint, symbol, name, image, price, change24h, detail }: TokenRowProps) {
  const title = symbol ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`
  const change = change24h === null ? null : formatPct(change24h, { signed: true })
  const spoken = [title, name, detail, price === null ? null : formatPrice(price), change && `${change} in 24 hours`]
  return (
    <View accessibilityLabel={spoken.filter(Boolean).join(', ')} accessible style={styles.row}>
      <View style={styles.icon}>
        <Text allowFontScaling={false} style={styles.letter}>
          {title.slice(0, 1)}
        </Text>
        {image ? <Image recyclingKey={mint} source={image} style={StyleSheet.absoluteFill} transition={150} /> : null}
      </View>
      <View style={styles.words}>
        <Text numberOfLines={1} style={styles.symbol}>
          {title}
        </Text>
        <Text numberOfLines={1} style={styles.detail}>
          {detail ?? name ?? ''}
        </Text>
      </View>
      <View style={styles.numbers}>
        {price === null ? null : <Text style={styles.price}>{formatPrice(price)}</Text>}
        {change ? <Text style={styles.detail}>{change}</Text> : null}
      </View>
    </View>
  )
}

const ICON = 40

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: 64, paddingVertical: spacing.sm },
  icon: {
    alignItems: 'center',
    backgroundColor: colors.hairline,
    borderRadius: radius.chip,
    height: ICON,
    justifyContent: 'center',
    overflow: 'hidden',
    width: ICON,
  },
  letter: { ...typography.headline, color: colors.ink2 },
  words: { flex: 1 },
  symbol: { ...typography.headline, color: colors.ink },
  detail: { ...typography.caption, color: colors.ink2 },
  numbers: { alignItems: 'flex-end' },
  price: { ...numeric('body'), color: colors.ink },
})
