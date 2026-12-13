import type { Heat, OwnCoin } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { moodOf } from '@/src/crowd/words'

const HOUR = 3600_000
const DAY = 24 * HOUR
export const MAX_A_DAY = 3
/** The same token again only after this long. */
const AGAIN_AFTER = 12 * HOUR
/** Local time. Nobody wants to be woken by a coin. */
const QUIET_FROM = 22
const QUIET_UNTIL = 8

/** Smaller amounts are not worth a buzz. */
const WORTH_A_WORD_USD = 5

/** An alert that was shown. Kept on the phone only. */
export interface Told {
  mint: string
  /** Epoch ms. */
  at: number
}

export interface Spike {
  mint: string
  title: string
  body: string
}

export const isQuietHour = (now: Date): boolean => now.getHours() >= QUIET_FROM || now.getHours() < QUIET_UNTIL

/** What is still worth remembering. */
export const recent = (told: readonly Told[], now: number): Told[] => told.filter((t) => now - t.at < DAY)

/** Whether another alert is allowed at all, before anything is loaded. */
export const mayTell = (told: readonly Told[], now: Date): boolean =>
  !isQuietHour(now) && recent(told, now.getTime()).length < MAX_A_DAY

/**
 * The hottest token of the last hour that the user has not heard about. The server only lists tokens that at
 * least three people bought, so an alert can never be about one person.
 */
export function findSpike(heat: Heat, told: readonly Told[], now: number, room: string | null): Spike | null {
  // A sample of strangers is never "near you".
  if (heat.source === 'seeker-sample') return null
  const token = heat.hot.find(
    (t) => t.symbol !== null && !told.some((x) => x.mint === t.mint && now - x.at < AGAIN_AFTER),
  )
  if (!token) return null
  const title = room
    ? copy.alerts.roomTitle(room)
    : heat.area === 'region'
      ? copy.alerts.regionTitle
      : copy.alerts.nearTitle
  return { mint: token.mint, title, body: copy.alerts.body(token.buyers, token.symbol!) }
}

/** Alerts about leaving are remembered apart from those about buying. */
const leavingKey = (mint: string) => `leaving:${mint}`

/**
 * One of the user's own coins that more people sold than bought today. At least three people sold it, or the
 * server would not say. The most valuable one first, so a forgotten airdrop never rings.
 */
export function findLeaving(
  coins: readonly OwnCoin[],
  told: readonly Told[],
  now: number,
): (Spike & { key: string }) | null {
  const coin = [...coins]
    .sort((a, b) => b.valueUsd - a.valueUsd)
    .find(
      (c) =>
        c.symbol !== null &&
        c.valueUsd >= WORTH_A_WORD_USD &&
        moodOf(c.crowd) === 'leaving' &&
        !told.some((x) => x.mint === leavingKey(c.mint) && now - x.at < AGAIN_AFTER),
    )
  if (!coin?.crowd?.soldToday) return null
  const who = copy.crowd.who(coin.crowd.source, coin.crowd.size)
  return {
    key: leavingKey(coin.mint),
    mint: coin.mint,
    title: copy.alerts.leavingTitle(coin.symbol!),
    body: copy.alerts.leavingBody(coin.crowd.soldToday, who),
  }
}
