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

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('requests', () => {
  it('asks for a nonce without a token and returns the input untouched, unknown fields included', async () => {
    const input = { ...INPUT, requestId: 'r-1' }
    const { api, send } = setup(async () => json({ input }))
    expect(await api.auth.nonce('W')).toEqual(input)
    const [url, init] = send.mock.calls[0]!
    expect(url).toBe('https://api.test/v1/auth/nonce')
    expect(init).toMatchObject({ method: 'POST', body: '{"address":"W"}' })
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
    expect(await rejection(api.auth.nonce('W'))).toMatchObject({ code, status, message })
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
