import { MAX_BUY_USD, MIN_BUY_USD } from '@thermal/shared/limits'

/** Whole dollars, for the chips. */
export const PRESETS = [5, 10, 25] as const

export type AmountError = 'empty' | 'invalid' | 'tooSmall' | 'tooLarge'
export type Amount = { usd: number; error?: undefined } | { usd: null; error: AmountError }

/**
 * Reads dollars typed by hand. Accepts "7.50" and "7,50". Anything that could be read two ways, like "1,000",
 * is refused rather than guessed.
 */
export function parseUsd(text: string): Amount {
  const typed = text.trim().replace(/^\$\s*/, '')
  if (!typed) return { usd: null, error: 'empty' }
  const match = /^(\d*)(?:[.,](\d{0,2}))?$/.exec(typed)
  if (!match || !(match[1] || match[2])) return { usd: null, error: 'invalid' }
  const usd = Number(`${match[1] || '0'}.${match[2] || '0'}`)
  if (usd < MIN_BUY_USD) return { usd: null, error: 'tooSmall' }
  if (usd > MAX_BUY_USD) return { usd: null, error: 'tooLarge' }
  return { usd }
}

/** "$10", "$7.50". */
export function formatUsd(usd: number): string {
  return `$${Number.isInteger(usd) ? usd : usd.toFixed(2)}`
}

/**
 * An exact amount like "1234.56789" as "1,234.56". Cuts extra digits instead of rounding, so it never shows
 * more than there is.
 */
export function formatAmount(amount: string): string {
  const [whole = '0', fraction = ''] = amount.split('.')
  const digits = whole.replace(/^0+(?=\d)/, '')
  // Small amounts keep four digits that mean something.
  const firstDigit = fraction.search(/[1-9]/)
  const places = digits === '0' ? (firstDigit < 0 ? 0 : firstDigit + 4) : digits.length >= 3 ? 2 : 4
  const shown = fraction.slice(0, places).replace(/0+$/, '')
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return shown ? `${grouped}.${shown}` : grouped
}
