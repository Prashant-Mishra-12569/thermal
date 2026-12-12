import { z } from 'zod'

export const tierSchema = z.enum(['seeker', 'wallet', 'explorer'])
const flairsSchema = z.object({ skr: z.boolean() })

/** Loose on purpose: a field we don't know must still reach the wallet and go back to the server. */
export const signInInputSchema = z.looseObject({
  domain: z.string().min(1),
  // Left out: the wallet fills in the account the user picks.
  address: z.string().min(1).optional(),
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

const tokenFields = {
  mint: z.string().min(1),
  symbol: z.string().nullable(),
  name: z.string().nullable(),
  image: z.string().nullable(),
  price: z.number().nullable(),
  change24h: z.number().nullable(),
}

export const heatSchema = z.object({
  // `h` is heat from 0 to 1. Buyers is null when there are fewer than 3.
  cells: z.array(z.object({ id: z.string(), h: z.number(), people: z.number(), buyers: z.number().nullable() })),
  hot: z.array(z.object({ ...tokenFields, buyers: z.number(), trend: z.string().nullable() })),
  people: z.number().nullable(),
  /** 'region' when it was too quiet nearby. */
  area: z.enum(['near', 'region', 'all']),
  updatedAt: z.number(),
})

export const trendingSchema = z.object({
  pools: z.array(z.object({ ...tokenFields, pool: z.string(), liquidity: z.number().nullable() })),
  updatedAt: z.number(),
})

export type Tier = z.infer<typeof tierSchema>
export type Heat = z.infer<typeof heatSchema>
export type HeatCell = Heat['cells'][number]
export type HotToken = Heat['hot'][number]
export type Trending = z.infer<typeof trendingSchema>
export type HeatScope = 'near' | 'all'
export type HeatWindow = '1h' | '24h' | '7d'
export interface HeatQuery {
  scope: HeatScope
  window: HeatWindow
  /** H3 cell at resolution 7. Needed for `near`. */
  cell?: string
  zoom: number
}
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
