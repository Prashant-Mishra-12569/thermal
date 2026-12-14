import type { z } from 'zod'
import { ApiError } from './errors'
import {
  answerSchema,
  balancesSchema,
  coinsSchema,
  executeSchema,
  heatSchema,
  mapAccessSchema,
  meSchema,
  movesSchema,
  nonceResponseSchema,
  okResponseSchema,
  orderSchema,
  patchMeResponseSchema,
  roomResponseSchema,
  tokenBundleSchema,
  trendingSchema,
  verifyResponseSchema,
  type Answer,
  type Balances,
  type ExecuteResult,
  type Heat,
  type MapAccess,
  type HeatQuery,
  type HeatWindow,
  type Me,
  type MePatch,
  type Moves,
  type Order,
  type OrderRequest,
  type OwnCoin,
  type Room,
  type SignInInput,
  type SignInOutput,
  type SignInSession,
  type TokenBundle,
  type Trending,
} from './schemas'
import type { TokenStore } from './token-store'

export interface ApiClient {
  auth: {
    nonce(): Promise<SignInInput>
    verify(body: { input: SignInInput; output: SignInOutput }): Promise<SignInSession>
  }
  me: {
    get(): Promise<Me>
    patch(patch: MePatch): Promise<Me>
    /** Deletes everything we store about this wallet, then signs out. */
    delete(): Promise<void>
  }
  /** Shares the rough area. The exact position never gets here. */
  checkIn(cell: string): Promise<void>
  heat(query: HeatQuery): Promise<Heat>
  map: {
    /** Opens the nearby map. From then on the user's buys count in their area for 24 hours. */
    open(): Promise<MapAccess>
  }
  trending(): Promise<Trending>
  rooms: {
    /** Makes a room and joins it. */
    create(room: { name: string; hours: number }): Promise<Room>
    find(code: string): Promise<Room>
    /** Leaves any other room. */
    join(code: string): Promise<Room>
    leave(id: string): Promise<void>
  }
  token(mint: string, options: { cell?: string; window: HeatWindow }): Promise<TokenBundle>
  balances(): Promise<Balances>
  /** Finds the coins in links, posts, addresses and names. Send clues only, never a whole message. */
  ask(clues: string): Promise<Answer>
  /** The user's own coins, and what the crowd does with them. */
  coins(): Promise<OwnCoin[]>
  /** Where people are going, and what they are leaving. */
  moves(): Promise<Moves>
  swap: {
    /** A price and a transaction to sign. Spends nothing. */
    order(request: OrderRequest): Promise<Order>
    /** Sends a signed buy. Real money: call it once per order. */
    execute(body: { requestId: string; signedTransaction: string }): Promise<ExecuteResult>
    /** The wallet sent the buy itself. Sends nothing, only asks how it went, so asking again is safe. */
    sent(body: { requestId: string; signature: string }): Promise<ExecuteResult>
  }
}

export interface ApiClientOptions {
  /** Defaults to EXPO_PUBLIC_API_URL. */
  baseUrl?: string
  tokens: TokenStore
  timeoutMs?: number
  fetch?: typeof fetch
  /** The server refused our token. It is already cleared when this runs. */
  onSessionExpired?: () => void
}

interface RequestOptions<T extends z.ZodType> {
  schema: T
  body?: unknown
  /** 'optional' sends the token when there is one. */
  auth?: boolean | 'optional'
  timeoutMs?: number
}

// The server reads the chain and trade history here, and the nonce only works once, so don't give up early.
const VERIFY_TIMEOUT_MS = 25_000
// Both wait for several other services.
const TOKEN_TIMEOUT_MS = 20_000
const ORDER_TIMEOUT_MS = 20_000
// The server answers within 30 seconds, even if the buy is not settled by then.
const EXECUTE_TIMEOUT_MS = 45_000

export function createApiClient(options: ApiClientOptions): ApiClient {
  const { tokens, onSessionExpired } = options
  // Expo only fills this in when it is written out in full.
  const baseUrl = (options.baseUrl ?? process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '')
  const send = options.fetch ?? fetch

  async function request<T extends z.ZodType>(
    method: string,
    path: string,
    opts: RequestOptions<T>,
  ): Promise<z.output<T>> {
    if (!baseUrl) throw new ApiError('NOT_CONFIGURED')
    const token = opts.auth ? await tokens.get() : null
    if (opts.auth === true && !token) throw new ApiError('UNAUTHORIZED', { status: 401 })

    const headers: Record<string, string> = { Accept: 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json'

    const { response, text } = await exchange(
      `${baseUrl}/v1${path}`,
      { method, headers, ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }) },
      opts.timeoutMs ?? options.timeoutMs ?? 10_000,
    )

    if (!response.ok) {
      const error = toApiError(response, text)
      // Leave a newer session alone if this was a late answer about an old one.
      if (token && response.status === 401 && (await tokens.get()) === token) {
        await tokens.clear()
        onSessionExpired?.()
      }
      throw error
    }

    const parsed = opts.schema.safeParse(parseJson(text))
    if (!parsed.success) throw new ApiError('BAD_RESPONSE', { status: response.status, cause: parsed.error })
    return parsed.data
  }

  /** One round trip. The timer also covers reading the body. */
  async function exchange(url: string, init: RequestInit, timeoutMs: number) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await send(url, { ...init, signal: controller.signal })
      return { response, text: await response.text() }
    } catch (cause) {
      throw new ApiError(controller.signal.aborted ? 'TIMEOUT' : 'NETWORK', { cause })
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    auth: {
      nonce: async () => (await request('POST', '/auth/nonce', { schema: nonceResponseSchema, body: {} })).input,
      verify: (body) =>
        request('POST', '/auth/verify', { schema: verifyResponseSchema, body, timeoutMs: VERIFY_TIMEOUT_MS }),
    },
    me: {
      get: () => request('GET', '/me', { schema: meSchema, auth: true }),
      patch: async (patch) =>
        (await request('PATCH', '/me', { schema: patchMeResponseSchema, body: patch, auth: true })).me,
      async delete() {
        await request('DELETE', '/me', { schema: okResponseSchema, auth: true })
        await tokens.clear()
      },
    },
    async checkIn(cell) {
      await request('POST', '/presence', { schema: okResponseSchema, body: { cell }, auth: true })
    },
    heat({ scope, window, cell, room, zoom }) {
      const query = [`scope=${scope}`, `window=${window}`, `zoom=${zoom}`]
      if (cell) query.push(`cell=${cell}`)
      if (room) query.push(`room=${room}`)
      return request('GET', `/heat?${query.join('&')}`, { schema: heatSchema, auth: 'optional' })
    },
    map: {
      open: () => request('POST', '/map/open', { schema: mapAccessSchema, auth: true }),
    },
    rooms: {
      create: async (body) => (await request('POST', '/rooms', { schema: roomResponseSchema, body, auth: true })).room,
      find: async (code) =>
        (await request('GET', `/rooms/${encodeURIComponent(code)}`, { schema: roomResponseSchema, auth: true })).room,
      join: async (code) =>
        (await request('POST', `/rooms/${encodeURIComponent(code)}/join`, { schema: roomResponseSchema, auth: true }))
          .room,
      async leave(id) {
        await request('POST', `/rooms/${encodeURIComponent(id)}/leave`, { schema: okResponseSchema, auth: true })
      },
    },
    trending: () => request('GET', '/trending', { schema: trendingSchema, auth: 'optional' }),
    token(mint, { cell, window }) {
      const query = [`window=${window}`]
      if (cell) query.push(`cell=${cell}`)
      return request('GET', `/token/${encodeURIComponent(mint)}?${query.join('&')}`, {
        schema: tokenBundleSchema,
        auth: 'optional',
        timeoutMs: TOKEN_TIMEOUT_MS,
      })
    },
    ask: (text) => request('POST', '/ask', { schema: answerSchema, body: { text }, timeoutMs: TOKEN_TIMEOUT_MS }),
    coins: async () =>
      (await request('GET', '/me/coins', { schema: coinsSchema, auth: true, timeoutMs: TOKEN_TIMEOUT_MS })).coins,
    moves: () => request('GET', '/crowd', { schema: movesSchema, auth: 'optional' }),
    balances: () => request('GET', '/wallet/balances', { schema: balancesSchema, auth: true }),
    swap: {
      order: (body) =>
        request('POST', '/swap/order', { schema: orderSchema, body, auth: true, timeoutMs: ORDER_TIMEOUT_MS }),
      execute: (body) =>
        request('POST', '/swap/execute', { schema: executeSchema, body, auth: true, timeoutMs: EXECUTE_TIMEOUT_MS }),
      sent: (body) =>
        request('POST', '/swap/sent', { schema: executeSchema, body, auth: true, timeoutMs: EXECUTE_TIMEOUT_MS }),
    },
  }
}

function toApiError(response: Response, text: string): ApiError {
  const body = parseJson(text) as { error?: { code?: unknown } } | null | undefined
  const code = body?.error?.code
  const retryAfter = Number(response.headers.get('retry-after'))
  return new ApiError(typeof code === 'string' && code ? code : codeForStatus(response.status), {
    status: response.status,
    retryAfterSec: retryAfter > 0 ? retryAfter : undefined,
  })
}

/** For errors from a proxy in front of the server, which have no code of ours. */
function codeForStatus(status: number) {
  if (status === 401) return 'UNAUTHORIZED'
  if (status === 404) return 'NOT_FOUND'
  if (status === 429) return 'RATE_LIMITED'
  return status >= 500 ? 'SERVICE_UNAVAILABLE' : 'BAD_REQUEST'
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
