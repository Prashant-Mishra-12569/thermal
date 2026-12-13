import { formatPct, formatPrice } from '@thermal/shared/format'
import type { Crowd } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'

const { crowd: words } = copy

/** The answer in up to three short sentences, the most important first. */
export function crowdAnswer(crowd: Crowd, token: string): { headline: string; still: string | null } {
  const who = words.who(crowd.source, crowd.size)
  if (crowd.buyers === null) return { headline: words.hardly(who, token), still: null }
  // "35 of 150 Seeker owners", but "5 people on Thermal": there the size says nothing yet.
  const bought = crowd.source === 'community' ? words.boughtPlain : words.bought
  const { holding } = crowd
  const still =
    holding === null
      ? null
      : holding === 'few'
        ? words.still.few
        : holding >= crowd.buyers
          ? words.still.all
          : words.still.some(holding)
  return { headline: bought(crowd.buyers, who, token), still }
}

/** Where the crowd is going today. */
export type Mood = 'leaving' | 'arriving' | 'steady'

export function moodOf(crowd: Crowd | null): Mood {
  const balance = (crowd?.boughtToday ?? 0) - (crowd?.soldToday ?? 0)
  return balance < 0 ? 'leaving' : balance > 0 ? 'arriving' : 'steady'
}

/** One short line for a list. */
export function crowdLine(crowd: Crowd | null): string {
  if (!crowd) return words.quiet
  const mood = moodOf(crowd)
  if (mood === 'leaving') return words.soldToday(crowd.soldToday!)
  if (mood === 'arriving') return words.boughtToday(crowd.boughtToday!)
  if (crowd.buyers === null) return words.nobody
  return typeof crowd.holding === 'number' ? words.holds(crowd.holding, crowd.buyers) : words.quiet
}

/** Prices within this many percent are the same to anyone but a trader. */
const SAME = 2

/** What the crowd paid, next to the price now. */
export function paidLine(paid: number | null, price: number | null): string | null {
  if (paid === null || price === null || paid <= 0) return null
  const change = (price / paid - 1) * 100
  const at = formatPrice(paid)
  if (Math.abs(change) < SAME) return words.paid.even(at)
  return (change > 0 ? words.paid.up : words.paid.down)(at, formatPct(Math.abs(change)))
}

/** Whether the user got in cheaper than the crowd. */
export function ownPriceLine(mine: number | null, theirs: number | null): string | null {
  if (mine === null || theirs === null || mine <= 0 || theirs <= 0) return null
  const difference = (mine / theirs - 1) * 100
  const { you } = copy.coins
  if (Math.abs(difference) < SAME) return you.same
  return (difference < 0 ? you.less : you.more)(formatPct(Math.abs(difference)))
}
