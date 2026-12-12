import { isAddress } from '@solana/kit'

/** The token address from a link, or null when it isn't one. Links can come from anywhere. */
export function readMint(param: string | string[] | undefined): string | null {
  return typeof param === 'string' && isAddress(param) ? param : null
}

/** The symbol, or a short address for a token without one. */
export function tokenLabel(mint: string, symbol: string | null | undefined): string {
  return symbol || `${mint.slice(0, 4)}…${mint.slice(-4)}`
}
