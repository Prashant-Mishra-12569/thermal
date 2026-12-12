import { afterEach, describe, expect, it, vi } from 'vitest'
import { copy } from '@/src/copy/strings'
import { createApiClient, type ApiClientOptions } from './client'
import { ApiError, messageForCode } from './errors'
import { createTokenStore, type SecureStorage } from './token-store'

const ME = { wallet: 'W', tier: 'wallet', flairs: { skr: false }, ghost: false, areaRes: 7, rooms: [] }
const INPUT = {
  domain: 'thermal-app.pages.dev',
  address: 'W',
  statement: 's',
  uri: 'https://thermal-app.pages.dev',
  version: '1',
  chainId: 'solana:mainnet',
  nonce: 'abcdef0123456789',
  issuedAt: '2026-12-12T10:00:00.000Z',
  expirationTime: '2026-12-12T10:10:00.000Z',
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })
const failure = (status: number, code: string, headers?: Record<string, string>) =>
  json({ error: { code, message: 'server words' } }, status, headers)

function memoryStorage(token: string | null): SecureStorage & { value: string | null } {
  return {
    value: token,
    async getItemAsync() {
      return this.value
    },
    async setItemAsync(_key, value) {
      this.value = value
    },
    async deleteItemAsync() {
      this.value = null
    },
  }
}

function setup(
  reply: typeof fetch,
  { token = 'jwt', ...over }: Partial<ApiClientOptions> & { token?: string | null } = {},
) {
  const storage = memoryStorage(token)
  const tokens = createTokenStore(storage)
  const send = vi.fn(reply)
  const onSessionExpired = vi.fn()
  const api = createApiClient({ baseUrl: 'https://api.test/', tokens, fetch: send, onSessionExpired, ...over })
  return { api, send, storage, tokens, onSessionExpired }
}

const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected a rejection')
    },
    (error: unknown) => error as ApiError,
  )

const BUNDLE = {
  token: { mint: 'M', symbol: 'JUP', name: null, image: null, decimals: 6, price: 0.84, change24h: null },
  chart: [{ t: 1_800_000_000, p: 0.8 }],
  local: { buyers: 11, trend: 'Heating up', area: 'near' },
  safety: { verdict: 'healthy', checks: [{ id: 'honeypot', level: 'ok', text: 'Fine' }], someUnavailable: false },
  pool: { address: 'P', dex: null, url: 'https://www.geckoterminal.com/solana/pools/P' },
  updatedAt: 1_800_000_000,
  stale: false,
}
const ORDER = {
  requestId: 'r',
  transaction: 'AQID',
  in: { mint: 'A', symbol: 'SOL', amount: '0.05', usd: 10 },
  out: { mint: 'B', amount: '11.87' },
  priceImpactPct: -0.1,
  feeUsd: null,
  expiresAt: 1_800_000_050,
  problem: null,
}
const EXECUTED = { status: 'success', signature: '5'.repeat(88), outAmount: '11.87', problem: null }

describe('tokens and buying', () => {
  it('asks for a token with the window and area, signed in or not', async () => {
    const { api, send } = setup(async () => json(BUNDLE), { token: null })
    expect(await api.token('M', { cell: '87283472bffffff', window: '7d' })).toEqual(BUNDLE)
    expect(send.mock.calls[0]![0]).toBe('https://api.test/v1/token/M?window=7d&cell=87283472bffffff')
    await api.token('M', { window: '24h' })
    expect(send.mock.calls[1]![0]).toBe('https://api.test/v1/token/M?window=24h')
  })

  it.each([
    ['an unknown verdict', { safety: { ...BUNDLE.safety, verdict: 'great' } }],
    ['no safety card', { safety: undefined }],
  ])('refuses a token with %s instead of showing it as safe', async (_case, over) => {
    const { api } = setup(async () => json({ ...BUNDLE, ...over }))
    expect((await rejection(api.token('M', { window: '24h' }))).code).toBe('BAD_RESPONSE')
  })

  it('reads a check level it does not know as plain information', async () => {
    const checks = [{ id: 'new', level: 'note', text: 'Includes exchange wallets' }]
    const { api } = setup(async () => json({ ...BUNDLE, safety: { ...BUNDLE.safety, checks } }))
    expect((await api.token('M', { window: '24h' })).safety.checks).toEqual([{ ...checks[0], level: 'info' }])
  })

  it('accepts a token with everything unknown', async () => {
    const empty = {
      ...BUNDLE,
      token: { ...BUNDLE.token, symbol: null, decimals: null, price: null },
      chart: null,
      local: { buyers: null, trend: null, area: 'all' },
      pool: null,
    }
    const { api } = setup(async () => json(empty))
    expect(await api.token('M', { window: '24h' })).toEqual(empty)
  })

  it('reads balances, also when they are unknown', async () => {
    const known = { amount: '0.42', usd: 61.5 }
    const unknown = { amount: null, usd: null }
    const { api } = setup(async () => json({ sol: known, usdc: unknown, skr: unknown }))
    expect(await api.balances()).toEqual({ sol: known, usdc: unknown, skr: unknown })
  })

  it('asks for an order with only what the user picked', async () => {
    const { api, send } = setup(async () => json(ORDER))
    expect(await api.swap.order({ payWith: 'SOL', outputMint: 'B', usd: 10 })).toEqual(ORDER)
    const [url, init] = send.mock.calls[0]!
    expect(url).toBe('https://api.test/v1/swap/order')
    expect(init).toMatchObject({ method: 'POST', body: '{"payWith":"SOL","outputMint":"B","usd":10}' })
  })

  it('reads an order with a problem', async () => {
    const problem = { code: 'NOT_ENOUGH_FUNDS', message: 'You need about 0.004 SOL more for this buy.' }
    const { api } = setup(async () => json({ ...ORDER, transaction: null, expiresAt: null, problem }))
    expect(await api.swap.order({ payWith: 'SOL', outputMint: 'B', usd: 10 })).toMatchObject({ problem })
  })

  it.each([
    ['an amount that is not a number', { out: { mint: 'B', amount: 'lots' } }],
    ['an empty transaction', { transaction: '' }],
    ['no problem field', { problem: undefined }],
  ])('refuses an order with %s', async (_case, over) => {
    const { api } = setup(async () => json({ ...ORDER, ...over }))
    const order = api.swap.order({ payWith: 'SOL', outputMint: 'B', usd: 10 })
    expect((await rejection(order)).code).toBe('BAD_RESPONSE')
  })

  it('sends a signed buy once and reads the result', async () => {
    const { api, send } = setup(async () => json(EXECUTED))
    expect(await api.swap.execute({ requestId: 'r', signedTransaction: 'AQID' })).toEqual(EXECUTED)
    expect(send).toHaveBeenCalledOnce()
  })

  it.each([{ status: 'ok' }, { signature: 'not a signature!' }])('does not believe a result with %o', async (over) => {
    const { api } = setup(async () => json({ ...EXECUTED, ...over }))
    const result = api.swap.execute({ requestId: 'r', signedTransaction: 'AQID' })
    expect((await rejection(result)).code).toBe('BAD_RESPONSE')
  })

  it('needs a session to buy', async () => {
    const { api, send } = setup(async () => json(EXECUTED), { token: null })
    const result = api.swap.execute({ requestId: 'r', signedTransaction: 'AQID' })
    expect((await rejection(result)).code).toBe('UNAUTHORIZED')
    expect(send).not.toHaveBeenCalled()
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('requests', () => {
  it('asks for a nonce without a token and returns the input untouched, unknown fields included', async () => {
    const input = { ...INPUT, requestId: 'r-1' }
    const { api, send } = setup(async () => json({ input }))
    expect(await api.auth.nonce()).toEqual(input)
    const [url, init] = send.mock.calls[0]!
    expect(url).toBe('https://api.test/v1/auth/nonce')
    expect(init).toMatchObject({ method: 'POST', body: '{}' })
    expect(init!.headers).not.toHaveProperty('Authorization')
  })

  it('reads, changes and deletes the account with the bearer token', async () => {
    const { api, send, storage, onSessionExpired } = setup(async (_url, init) => {
      if (init?.method === 'GET') return json(ME)
      if (init?.method === 'PATCH') return json({ me: { ...ME, ghost: true } })
      return json({ ok: true })
    })
    expect(await api.me.get()).toEqual(ME)
    expect((await api.me.patch({ ghost: true })).ghost).toBe(true)
    await api.me.delete()
    expect(send.mock.calls.map(([url, init]) => [init!.method, url, init!.body])).toEqual([
      ['GET', 'https://api.test/v1/me', undefined],
      ['PATCH', 'https://api.test/v1/me', '{"ghost":true}'],
      ['DELETE', 'https://api.test/v1/me', undefined],
    ])
    for (const [, init] of send.mock.calls) expect(init!.headers).toHaveProperty('Authorization', 'Bearer jwt')
    expect(storage.value).toBeNull()
    expect(onSessionExpired).not.toHaveBeenCalled()
  })

  it('reads the address of the server from the environment', async () => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://env.test')
    const { api, send } = setup(async () => json(ME), { baseUrl: undefined })
    await api.me.get()
    expect(send.mock.calls[0]![0]).toBe('https://env.test/v1/me')
  })

  it('does not call anything without a server address or a token', async () => {
    const unset = setup(async () => json(ME), { baseUrl: '' })
    expect((await rejection(unset.api.me.get())).code).toBe('NOT_CONFIGURED')
    const signedOut = setup(async () => json(ME), { token: null })
    expect((await rejection(signedOut.api.me.get())).code).toBe('UNAUTHORIZED')
    expect(unset.send).not.toHaveBeenCalled()
    expect(signedOut.send).not.toHaveBeenCalled()
  })
})

describe('heat', () => {
  const HEAT = { cells: [], hot: [], people: null, area: 'all', updatedAt: 1 }
  const ask = (body: unknown) => setup(async () => json(body)).api.heat({ scope: 'all', window: '24h', zoom: 5 })

  it('says where the numbers come from, when the server does', async () => {
    expect(await ask(HEAT)).not.toHaveProperty('source')
    const sample = { source: 'seeker-sample', sampleSize: 150 }
    expect(await ask({ ...HEAT, ...sample })).toMatchObject(sample)
  })

  it('refuses a source it does not know, so it is never shown as people on Thermal', async () => {
    expect((await rejection(ask({ ...HEAT, source: 'other' }))).code).toBe('BAD_RESPONSE')
  })
})

describe('sessions', () => {
  it('clears the session on a 401', async () => {
    const { api, storage, onSessionExpired } = setup(async () => failure(401, 'UNAUTHORIZED'))
    const error = await rejection(api.me.get())
    expect(error).toMatchObject({ code: 'UNAUTHORIZED', status: 401, message: copy.errors.signInAgain })
    expect(storage.value).toBeNull()
    expect(onSessionExpired).toHaveBeenCalledOnce()
  })

  it('keeps a newer session when a late 401 is about the old one', async () => {
    const { api, tokens, storage, onSessionExpired } = setup(async () => {
      await tokens.set('newer')
      return failure(401, 'UNAUTHORIZED')
    })
    await rejection(api.me.get())
    expect(storage.value).toBe('newer')
    expect(onSessionExpired).not.toHaveBeenCalled()
  })

  it('keeps the session when the problem is not the session', async () => {
    const { api, storage } = setup(async () => failure(500, 'INTERNAL'))
    await rejection(api.me.get())
    expect(storage.value).toBe('jwt')
  })

  it('survives broken secure storage', async () => {
    const broken = async () => {
      throw new Error('keystore')
    }
    const tokens = createTokenStore({ getItemAsync: broken, setItemAsync: broken, deleteItemAsync: broken })
    expect(await tokens.get()).toBeNull()
    await tokens.set('jwt')
    expect(await tokens.get()).toBe('jwt')
    await tokens.clear()
    expect(await tokens.get()).toBeNull()
  })
})

describe('errors', () => {
  it.each([
    [429, 'RATE_LIMITED', copy.errors.tooMany],
    [401, 'NONCE_INVALID', copy.errors.signInExpired],
    [401, 'BAD_SIGNATURE', copy.errors.badSignature],
    [403, 'GHOST_MODE', copy.errors.ghostMode],
    [501, 'NOT_AVAILABLE', copy.errors.notAvailable],
    [500, 'INTERNAL', copy.states.unknownError],
    [418, 'SOMETHING_NEW', copy.states.unknownError],
  ])('%i %s becomes friendly words', async (status, code, message) => {
    const { api } = setup(async () => failure(status, code))
    expect(await rejection(api.auth.nonce())).toMatchObject({ code, status, message })
  })

  it('reads how long to wait', async () => {
    const { api } = setup(async () => failure(429, 'RATE_LIMITED', { 'Retry-After': '42' }))
    expect((await rejection(api.me.get())).retryAfterSec).toBe(42)
  })

  it('handles a proxy error page', async () => {
    const { api } = setup(async () => new Response('<html>Bad gateway</html>', { status: 502 }))
    expect(await rejection(api.me.get())).toMatchObject({ code: 'SERVICE_UNAVAILABLE', status: 502 })
  })

  it('refuses an answer it does not understand', async () => {
    for (const body of [{ ...ME, tier: 'whale' }, {}, null]) {
      const { api } = setup(async () => json(body))
      expect((await rejection(api.me.get())).code).toBe('BAD_RESPONSE')
    }
  })

  it('tells a lost connection from a slow one', async () => {
    const offline = setup(async () => {
      throw new TypeError('Network request failed')
    })
    expect(await rejection(offline.api.me.get())).toMatchObject({
      code: 'NETWORK',
      status: 0,
      message: copy.errors.unreachable,
    })

    vi.useFakeTimers()
    const slow = setup(
      (_url, init) =>
        new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new Error('aborted')))),
      { timeoutMs: 1000 },
    )
    const pending = rejection(slow.api.me.get())
    await vi.advanceTimersByTimeAsync(1000)
    expect(await pending).toMatchObject({ code: 'TIMEOUT', message: copy.errors.timeout })
  })

  it('is not confused by codes that look like object properties', () => {
    expect(messageForCode('constructor')).toBe(copy.states.unknownError)
  })
})
