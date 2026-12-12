import { Pressable, StyleSheet, Text, View } from 'react-native'
import { formatPct, formatPrice } from '@thermal/shared/format'
import { colors, spacing } from '@/src/theme/tokens'
import { numeric, typography } from '@/src/theme/typography'
import { tokenLabel } from '@/src/token/mint'
import { TokenIcon } from './token-icon'

export interface TokenRowProps {
  mint: string
  symbol: string | null
  name: string | null
  image: string | null
  price: number | null
  change24h: number | null
  detail?: string
  /** From 0 to 1: how many bought it, compared with the first on the list. */
  heat?: number
  onPress: () => void
}

/** A value we don't have is left out, never filled in. */
export function TokenRow({ mint, symbol, name, image, price, change24h, detail, heat, onPress }: TokenRowProps) {
  const title = tokenLabel(mint, symbol)
  const change = change24h === null ? null : formatPct(change24h, { signed: true })
  const spoken = [title, name, detail, price === null ? null : formatPrice(price), change && `${change} in 24 hours`]
  return (
    <Pressable
      accessibilityLabel={spoken.filter(Boolean).join(', ')}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <TokenIcon heat={heat} image={image} label={title} mint={mint} size={48} />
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
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: 68, paddingVertical: spacing.sm },
  pressed: { opacity: 0.6 },
  words: { flex: 1 },
  symbol: { ...typography.headline, color: colors.ink },
  detail: { ...typography.caption, color: colors.ink2 },
  numbers: { alignItems: 'flex-end' },
  price: { ...numeric('body'), color: colors.ink },
})
