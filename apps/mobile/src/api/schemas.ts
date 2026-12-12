import { z } from 'zod'

export const tierSchema = z.enum(['seeker', 'wallet', 'explorer'])
const flairsSchema = z.object({ skr: z.boolean() })

/** Loose on purpose: a field we don't know must still reach the wallet and go back to the server. */
export const signInInputSchema = z.looseObject({
  domain: z.string().min(1),
  address: z.string().min(1),
  statement: z.string(),
  uri: z.string(),
  version: z.string(),
  chainId: z.string(),
  nonce: z.string().min(1),
  issuedAt: z.string(),
  expirationTime: z.string(),
})

export const nonceResponseSchema = z.object({ input: signInInputSchema })

export const verifyResponseSchema = z.object({
  token: z.string().min(1),
  tier: tierSchema,
  flairs: flairsSchema,
})

export const meSchema = z.object({
  wallet: z.string(),
  tier: tierSchema,
  flairs: flairsSchema,
  ghost: z.boolean(),
  areaRes: z.union([z.literal(6), z.literal(7)]),
  // Always empty until rooms ship.
  rooms: z.array(z.unknown()),
})

export const patchMeResponseSchema = z.object({ me: meSchema })
export const okResponseSchema = z.object({ ok: z.literal(true) })

export type Tier = z.infer<typeof tierSchema>
export type SignInInput = z.infer<typeof signInInputSchema>
export type SignInSession = z.infer<typeof verifyResponseSchema>
export type Me = z.infer<typeof meSchema>

/** What the wallet signed. All byte fields are standard base64. */
export interface SignInOutput {
  account: { address: string; publicKey?: string }
  signedMessage: string
  signature: string
  /** True when the text was signed as a plain message. */
  fallback?: boolean
}

export interface MePatch {
  ghost?: boolean
  /** 7 is a neighbourhood, 6 is a city. */
  areaRes?: 6 | 7
  /** Expo push token. Null turns push off. */
  pushToken?: string | null
  notifSpikes?: boolean
  notifRooms?: boolean
}
