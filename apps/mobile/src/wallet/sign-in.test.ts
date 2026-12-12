import { generateKeyPairSync, sign as ed25519 } from 'node:crypto'
import { getAddressDecoder } from '@solana/kit'
import { createSignInMessage, verifyMessageSignature } from '@solana/wallet-standard-util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiClient } from '@/src/api/client'
import type { SignInInput, SignInOutput } from '@/src/api/schemas'
import { createTokenStore } from '@/src/api/token-store'
import { copy } from '@/src/copy/strings'
import { signIn, type SignInStep } from './sign-in'
import { WalletError, type ThermalWallet } from './types'

const DOMAIN = 'getthermal.pages.dev'
const STANDARD_BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, 'base64'))

function createKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const raw = new Uint8Array(Buffer.from(publicKey.export({ format: 'jwk' }).x as string, 'base64url'))
  return {
    address: getAddressDecoder().decode(raw) as string,
    publicKey: raw,
    sign: (message: Uint8Array) => new Uint8Array(ed25519(null, message, privateKey)),
  }
}
type Key = ReturnType<typeof createKey>

function serverInput(): SignInInput {
  return {
    domain: DOMAIN,
    statement: "Sign in to Thermal. It's free and doesn't move any money.",
    uri: `https://${DOMAIN}`,
    version: '1',
    chainId: 'solana:mainnet',
    nonce: '0123456789abcdef0123456789abcdef',
    issuedAt: '2026-12-12T10:00:00.000Z',
    expirationTime: '2026-12-12T10:10:00.000Z',
  }
}

/** The text the server rebuilds and checks, written out so a library change cannot slip by. */
const textFor = (address: string) =>
  [
    'getthermal.pages.dev wants you to sign in with your Solana account:',
    address,
    '',
    "Sign in to Thermal. It's free and doesn't move any money.",
    '',
    'URI: https://getthermal.pages.dev',
    'Version: 1',
    'Chain ID: solana:mainnet',
    'Nonce: 0123456789abcdef0123456789abcdef',
    'Issued At: 2026-12-12T10:00:00.000Z',
    'Expiration Time: 2026-12-12T10:10:00.000Z',
  ].join('\n')

/** Follows the rules of the real verify route, including the one-time nonce. */
function fakeServer() {
  let open = false
  const state = { rejectWith: null as string | null, verified: [] as { input: SignInInput; output: SignInOutput }[] }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const reject = (code: string) => json({ error: { code, message: 'no' } }, 401)

  const send = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url).replace('https://api.test/v1', '')
    const body = init?.body ? JSON.parse(init.body as string) : undefined
    if (path === '/auth/nonce') {
      open = true
      return json({ input: serverInput() })
    }
    if (path !== '/auth/verify') return reject('UNAUTHORIZED')

    state.verified.push(body)
    const { output } = body as { output: SignInOutput }
    if (state.rejectWith) return reject(state.rejectWith)
    if (!open) return reject('NONCE_INVALID')
    open = false
    const valid = verifyMessageSignature({
      message: new TextEncoder().encode(textFor(output.account.address)),
      signedMessage: bytes(output.signedMessage),
      signature: bytes(output.signature),
      publicKey: output.account.publicKey ? bytes(output.account.publicKey) : key.publicKey,
    })
    return valid ? json({ token: 'jwt-1', tier: 'wallet', flairs: { skr: true } }) : reject('BAD_SIGNATURE')
  })
  return { send, state }
}

function fakeWallet(signer: Key, saved: boolean) {
  return {
    restore: vi.fn<ThermalWallet['restore']>(async () => (saved ? { address: signer.address } : null)),
    connect: vi.fn<ThermalWallet['connect']>(async () => ({ address: signer.address })),
    signIn: vi.fn<NonNullable<ThermalWallet['signIn']>>(async (input) => {
      // Like a real wallet, fills in the account the user picked.
      const signedMessage = createSignInMessage({ ...input, address: signer.address })
      const { address, publicKey } = signer
      return { address, publicKey, signedMessage, signature: signer.sign(signedMessage) }
    }),
    signMessage: vi.fn<ThermalWallet['signMessage']>(
      async (_address, message) => new Uint8Array([...message, ...signer.sign(message)]),
    ),
    disconnect: vi.fn<ThermalWallet['disconnect']>(async () => undefined),
  }
}

let key: Key
let server: ReturnType<typeof fakeServer>
let stored: string | null

beforeEach(() => {
  key = createKey()
  server = fakeServer()
  stored = null
})

function setup({ saved = false } = {}) {
  const wallet = fakeWallet(key, saved)
  const tokens = createTokenStore({
    getItemAsync: async () => stored,
    setItemAsync: async (_key, value) => void (stored = value),
    deleteItemAsync: async () => void (stored = null),
  })
  const api = createApiClient({ baseUrl: 'https://api.test', tokens, fetch: server.send })
  const waitForForeground = vi.fn(async () => true)
  const steps: SignInStep[] = []
  const run = (over: Partial<ThermalWallet> = {}) =>
    signIn({ wallet: { ...wallet, ...over }, api, tokens, waitForForeground, onStep: (step) => steps.push(step) })
  return { wallet, api, waitForForeground, steps, run }
}

describe('normal sign-in', () => {
  it('connects and signs in one go, and stores the session', async () => {
    const { wallet, run, steps } = setup()
    expect(await run()).toEqual({ status: 'signed-in', address: key.address, tier: 'wallet', flairs: { skr: true } })
    expect(stored).toBe('jwt-1')
    expect(steps).toEqual(['preparing', 'signing', 'checking'])
    expect(wallet.signIn).toHaveBeenCalledExactlyOnceWith(serverInput())
    expect(wallet.connect).not.toHaveBeenCalled()
    expect(wallet.signMessage).not.toHaveBeenCalled()

    const { input, output } = server.state.verified[0]!
    expect(input).toEqual(serverInput())
    expect(Object.keys(output).sort()).toEqual(['account', 'signature', 'signedMessage'])
    expect(output.account.address).toBe(key.address)
    for (const value of [output.account.publicKey!, output.signedMessage, output.signature]) {
      expect(value).toMatch(STANDARD_BASE64)
    }
    expect(bytes(output.account.publicKey!)).toEqual(key.publicKey)
    expect(bytes(output.signature)).toHaveLength(64)
  })

  it('asks afresh instead of reusing a saved connection, which wallets may silently refuse', async () => {
    const { wallet, run } = setup({ saved: true })
    expect((await run()).status).toBe('signed-in')
    expect(wallet.disconnect).toHaveBeenCalledBefore(wallet.signIn)
    expect(wallet.signIn).toHaveBeenCalledOnce()
    expect(wallet.connect).not.toHaveBeenCalled()
  })
})

describe('signing a plain message instead', () => {
  it('builds the same bytes as the server', async () => {
    const { wallet, run } = setup()
    await run({ signIn: undefined })
    const [address, message] = wallet.signMessage.mock.calls[0]!
    expect(address).toBe(key.address)
    expect(Buffer.from(message).equals(Buffer.from(textFor(key.address), 'utf8'))).toBe(true)
  })

  it('takes the signature from the last 64 bytes', async () => {
    const { run } = setup()
    expect((await run({ signIn: undefined })).status).toBe('signed-in')
    const { input, output } = server.state.verified[0]!
    expect(input).toEqual(serverInput())
    const message = new TextEncoder().encode(textFor(key.address))
    expect(output).toEqual({
      account: { address: key.address },
      signedMessage: Buffer.from(message).toString('base64'),
      signature: Buffer.from(key.sign(message)).toString('base64'),
      fallback: true,
    })
  })

  it('is used when the wallet says it cannot sign in, once our app is back in front', async () => {
    const { wallet, run, waitForForeground } = setup()
    wallet.signIn.mockRejectedValue(new WalletError('unsupported'))
    expect((await run()).status).toBe('signed-in')
    expect(wallet.signIn).toHaveBeenCalledOnce()
    expect(wallet.signMessage).toHaveBeenCalledOnce()
    expect(waitForForeground).toHaveBeenCalledTimes(3)
  })

  it('fails when the wallet returns something too short to hold a signature', async () => {
    const { run } = setup()
    const result = await run({ signIn: undefined, signMessage: async () => new Uint8Array(10) })
    expect(result).toEqual({ status: 'failed', code: 'failed', message: copy.signIn.walletProblem })
    expect(server.state.verified).toHaveLength(0)
  })
})

describe('when the user stops', () => {
  const cancelled = { status: 'cancelled', message: 'No worries, nothing was signed.' }

  it('is calm about a refused connection', async () => {
    const { wallet, run } = setup()
    wallet.signIn.mockRejectedValue(new WalletError('not-authorized'))
    expect(await run()).toEqual(cancelled)
    expect(wallet.signIn).toHaveBeenCalledOnce()
    expect(server.state.verified).toHaveLength(0)
  })

  it('is calm about a refused signature, and does not ask in another way', async () => {
    const { wallet, run } = setup({ saved: true })
    wallet.signIn.mockRejectedValue(new WalletError('cancelled'))
    expect(await run()).toEqual(cancelled)
    expect(wallet.signMessage).not.toHaveBeenCalled()
    expect(stored).toBeNull()
  })

  it('is calm about a refused plain message', async () => {
    const { wallet, run } = setup()
    wallet.signMessage.mockRejectedValue(new WalletError('cancelled'))
    expect(await run({ signIn: undefined })).toEqual(cancelled)
  })

  it('does not open the wallet again if they never came back to the app', async () => {
    const { wallet, run, waitForForeground } = setup()
    waitForForeground.mockResolvedValueOnce(true).mockResolvedValue(false)
    expect(await run({ signIn: undefined })).toEqual(cancelled)
    expect(wallet.signMessage).not.toHaveBeenCalled()
  })
})

describe('wallet problems', () => {
  it('points to a wallet app when there is none', async () => {
    const { wallet, run } = setup()
    wallet.signIn.mockRejectedValue(new WalletError('no-wallet'))
    expect(await run()).toEqual({
      status: 'no-wallet',
      message: 'No wallet app found. Install Phantom or Solflare, then come back.',
    })
  })

  it('never retries after a closed session', async () => {
    const { wallet, run } = setup({ saved: true })
    wallet.signIn.mockRejectedValue(new WalletError('session-closed'))
    expect(await run()).toEqual({ status: 'failed', code: 'session-closed', message: copy.signIn.sessionClosed })
    expect(wallet.signIn).toHaveBeenCalledOnce()
    expect(wallet.signMessage).not.toHaveBeenCalled()
    expect(wallet.connect).not.toHaveBeenCalled()
  })

  it('turns an unexpected crash into plain words', async () => {
    const { run } = setup()
    const result = await run({ signIn: async () => Promise.reject(new Error('boom')) })
    expect(result).toEqual({ status: 'failed', code: 'failed', message: copy.signIn.walletProblem })
  })
})

describe('right after the wallet closes', () => {
  afterEach(() => void vi.useRealTimers())

  it('sends nothing until our app is back in front, because Android blocks the network before that', async () => {
    const { run, waitForForeground } = setup()
    let comeBack = (_: boolean) => {}
    waitForForeground.mockReturnValueOnce(new Promise((resolve) => (comeBack = resolve)))
    const result = run()
    await vi.waitFor(() => expect(waitForForeground).toHaveBeenCalledOnce())
    expect(server.state.verified).toHaveLength(0)
    comeBack(true)
    expect((await result).status).toBe('signed-in')
  })

  it('tries again when the network is not back yet, without asking for another signature', async () => {
    vi.useFakeTimers()
    const { wallet, run } = setup()
    const real = server.send.getMockImplementation()!
    let drops = 2
    server.send.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/verify') && drops-- > 0) throw new TypeError('Network request failed')
      return real(url, init)
    })
    const result = run()
    await vi.advanceTimersByTimeAsync(5000)
    expect((await result).status).toBe('signed-in')
    expect(wallet.signIn).toHaveBeenCalledOnce()
  })

  it('gives up with plain words when the network stays away', async () => {
    vi.useFakeTimers()
    const { run } = setup()
    const real = server.send.getMockImplementation()!
    server.send.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/verify')) throw new TypeError('Network request failed')
      return real(url, init)
    })
    const result = run()
    await vi.advanceTimersByTimeAsync(5000)
    expect(await result).toEqual({ status: 'failed', code: 'NETWORK', message: copy.errors.unreachable })
    expect(stored).toBeNull()
  })
})

describe('server problems', () => {
  it('reports a rejection once and stores nothing', async () => {
    const { run } = setup()
    server.state.rejectWith = 'BAD_SIGNATURE'
    expect(await run()).toEqual({ status: 'failed', code: 'BAD_SIGNATURE', message: copy.errors.badSignature })
    expect(server.state.verified).toHaveLength(1)
    expect(stored).toBeNull()
  })

  it('says so when the sign-in request expired', async () => {
    const { run } = setup()
    server.state.rejectWith = 'NONCE_INVALID'
    expect(await run()).toMatchObject({ status: 'failed', code: 'NONCE_INVALID', message: copy.errors.signInExpired })
  })

  it('signs in again after the session expired', async () => {
    stored = 'old-jwt'
    const { api, run } = setup({ saved: true })
    await expect(api.me.get()).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(stored).toBeNull()
    expect((await run()).status).toBe('signed-in')
    expect(stored).toBe('jwt-1')
  })
})
