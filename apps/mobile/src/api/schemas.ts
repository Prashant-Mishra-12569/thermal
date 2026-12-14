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

export const roomSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1),
  name: z.string(),
  /** Unix seconds. */
  endsAt: z.number(),
  /** For the QR code. */
  joinUrl: z.string(),
  /** Null when fewer than 3. */
  members: z.number().nullable(),
  joined: z.boolean(),
  host: z.boolean(),
})
export const roomResponseSchema = z.object({ room: roomSchema })

export const meSchema = z.object({
  wallet: z.string(),
  tier: tierSchema,
  flairs: flairsSchema,
  ghost: z.boolean(),
  areaRes: z.union([z.literal(6), z.literal(7)]),
  /** At most one: joining a room leaves the last one. */
  rooms: z.array(roomSchema),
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
  hot: z.array(
    z.object({
      ...tokenFields,
      buyers: z.number(),
      /** How many of them still have it. 'few' is fewer than 3. Null or missing when we don't know. */
      holding: z.union([z.number(), z.literal('few')]).nullish(),
      trend: z.string().nullable(),
    }),
  ),
  people: z.number().nullable(),
  /** 'region' when it was too quiet nearby. */
  area: z.enum(['near', 'region', 'all', 'room']),
  updatedAt: z.number(),
  /** 'seeker-sample': public trades of a sample of Seeker owners, not people on Thermal. Missing on older servers. */
  source: z.enum(['community', 'seeker-sample']).optional(),
  /** Wallets in the sample. */
  sampleSize: z.number().optional(),
  /**
   * The nearby map is closed to this user: nothing nearby and no places are in the answer. Missing when it is open,
   * and on older servers.
   */
  locked: z
    .object({
      reason: z.enum(['share', 'notice', 'paused']),
      /** Unix seconds when it opens again, for 'paused'. */
      until: z.number().nullable(),
    })
    .optional(),
})

/** Whether the user may see what is bought near them. Opening it counts their buys there for 24 hours. */
export const mapAccessSchema = z.object({
  open: z.boolean(),
  reason: z.enum(['share', 'notice', 'paused']).optional(),
  /** Unix seconds: when the 24 hours end, or when a paused map opens again. */
  until: z.number().nullable(),
})

export const trendingSchema = z.object({
  pools: z.array(z.object({ ...tokenFields, pool: z.string(), liquidity: z.number().nullable() })),
  updatedAt: z.number(),
})

/** A level this build doesn't know is shown as plain information, never as good. */
const levelSchema = z.enum(['ok', 'warn', 'risk', 'info']).catch('info')

const sourceSchema = z.enum(['community', 'seeker-sample'])

/** What one group of people did with one token. Null counts mean fewer than 3, zero included. */
export const crowdSchema = z.object({
  source: sourceSchema,
  /** How many people were looked at. */
  size: z.number().nullable(),
  /** This week. */
  buyers: z.number().nullable(),
  holding: z.union([z.number(), z.literal('few')]).nullable(),
  boughtToday: z.number().nullable(),
  soldToday: z.number().nullable(),
  /** What they paid on average, in USD. */
  paid: z.number().nullable(),
})

const moveSchema = crowdSchema.extend(tokenFields)
export const movesSchema = z.object({
  source: sourceSchema,
  size: z.number().nullable(),
  arriving: z.array(moveSchema),
  leaving: z.array(moveSchema),
  updatedAt: z.number(),
})

export const answerSchema = z.object({
  coins: z.array(
    z.object({
      ...tokenFields,
      crowd: crowdSchema.nullable(),
      /** Coins that use this name. Above 1, the name proves nothing. */
      sameName: z.number(),
      listed: z.boolean().nullable(),
    }),
  ),
  /** There was only a name, no address. */
  byName: z.boolean(),
  readPost: z.boolean(),
})

export const coinsSchema = z.object({
  coins: z.array(
    z.object({
      ...tokenFields,
      amount: z.number(),
      valueUsd: z.number(),
      /** What the user paid on average, in USD. */
      paid: z.number().nullable(),
      crowd: crowdSchema.nullable(),
    }),
  ),
})

export const tokenBundleSchema = z.object({
  token: z.object({ ...tokenFields, decimals: z.number().nullable() }),
  /** Last 24 hours, oldest first. `t` is unix seconds, `p` is USD. */
  chart: z.array(z.object({ t: z.number(), p: z.number() })).nullable(),
  local: z.object({
    buyers: z.number().nullable(),
    trend: z.string().nullable(),
    area: z.enum(['near', 'region', 'all']),
  }),
  /** Missing from older servers. */
  crowd: crowdSchema.nullish(),
  // Strict on purpose: a verdict we don't know must never pass as a good one.
  safety: z.object({
    verdict: z.enum(['healthy', 'careful', 'red']),
    checks: z.array(
      z.object({
        id: z.string(),
        level: levelSchema,
        text: z.string().min(1),
        /** The same as a short question and answer. Missing from older servers. */
        label: z.string().optional(),
        value: z.string().optional(),
        /** Why it matters. Null when it is fine. */
        why: z.string().nullish(),
      }),
    ),
    someUnavailable: z.boolean(),
  }),
  pool: z.object({ address: z.string(), dex: z.string().nullable(), url: z.string() }).nullable(),
  updatedAt: z.number(),
  /** Some part is an older copy. */
  stale: z.boolean(),
})

/** Whole tokens as exact text, like "1.5". */
const decimalSchema = z.string().regex(/^\d+(\.\d+)?$/)
const balanceSchema = z.object({ amount: decimalSchema.nullable(), usd: z.number().nullable() })
export const balancesSchema = z.object({ sol: balanceSchema, usdc: balanceSchema, skr: balanceSchema })

const problemSchema = z.object({ code: z.string(), message: z.string().min(1) })

export const orderSchema = z.object({
  requestId: z.string().min(1),
  /** Base64, for the wallet to sign unchanged. Null when there is a problem. */
  transaction: z.string().min(1).nullable(),
  in: z.object({ mint: z.string(), symbol: z.string(), amount: decimalSchema, usd: z.number().nullable() }),
  out: z.object({ mint: z.string(), amount: decimalSchema }),
  /** Percentage points. Below zero is worse than the market price. */
  priceImpactPct: z.number().nullable(),
  feeUsd: z.number().nullable(),
  /** Unix seconds. */
  expiresAt: z.number().nullable(),
  /** `wallet`: the wallet signs and sends it itself. Missing or `server`: it comes back to us signed. */
  send: z.enum(['wallet', 'server']).nullish(),
  problem: problemSchema.nullable(),
})

export const executeSchema = z.object({
  status: z.enum(['success', 'failed', 'unknown']),
  signature: z
    .string()
    .regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/)
    .nullable(),
  outAmount: decimalSchema.nullable(),
  problem: problemSchema.nullable(),
})

export type Tier = z.infer<typeof tierSchema>
export type Heat = z.infer<typeof heatSchema>
export type MapLock = NonNullable<Heat['locked']>
export type MapAccess = z.infer<typeof mapAccessSchema>
export type HeatCell = Heat['cells'][number]
export type HotToken = Heat['hot'][number]
export type Trending = z.infer<typeof trendingSchema>
export type TokenBundle = z.infer<typeof tokenBundleSchema>
export type SafetyCheck = TokenBundle['safety']['checks'][number]
export type Balances = z.infer<typeof balancesSchema>
export type Crowd = z.infer<typeof crowdSchema>
export type Moves = z.infer<typeof movesSchema>
export type Move = Moves['arriving'][number]
export type Answer = z.infer<typeof answerSchema>
export type AskedCoin = Answer['coins'][number]
export type OwnCoin = z.infer<typeof coinsSchema>['coins'][number]
export type Order = z.infer<typeof orderSchema>
export type ExecuteResult = z.infer<typeof executeSchema>
export type PayToken = 'SOL' | 'USDC' | 'SKR'
/** What the user picked. */
export interface OrderRequest {
  payWith: PayToken
  outputMint: string
  usd: number
}
export type Room = z.infer<typeof roomSchema>
export type HeatScope = 'near' | 'room' | 'all'
export type HeatWindow = '1h' | '24h' | '7d'
export interface HeatQuery {
  scope: HeatScope
  window: HeatWindow
  /** H3 cell at resolution 7. Needed for `near`. */
  cell?: string
  /** Room id. Needed for `room`. */
  room?: string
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
}
