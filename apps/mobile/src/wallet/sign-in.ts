import { createSignInMessage } from '@solana/wallet-standard-util'
import { fromUint8Array as toBase64 } from 'js-base64'
import type { ApiClient } from '@/src/api/client'
import { ApiError } from '@/src/api/errors'
import type { SignInInput, SignInOutput, SignInSession } from '@/src/api/schemas'
import type { TokenStore } from '@/src/api/token-store'
import { copy } from '@/src/copy/strings'
import { WalletError, type ThermalWallet } from './types'

const SIGNATURE_BYTES = 64
const RETRY_DELAYS_MS = [500, 1500]

export type SignInStep = 'preparing' | 'signing' | 'checking'

export interface SignInDeps {
  wallet: ThermalWallet
  api: Pick<ApiClient, 'auth'>
  tokens: TokenStore
  /** Resolves true once our app is in front again, false if the user went elsewhere. */
  waitForForeground: () => Promise<boolean>
  onStep?: (step: SignInStep) => void
}

/** Every `message` is ready to show. */
export type SignInResult =
  | { status: 'signed-in'; address: string; tier: SignInSession['tier']; flairs: SignInSession['flairs'] }
  | { status: 'cancelled'; message: string }
  | { status: 'no-wallet'; message: string }
  | { status: 'failed'; code: string; message: string }

/**
 * Proves the user owns their wallet and stores the session. Never throws, and never retries on its own:
 * the user decides whether to open the wallet again.
 *
 * Connecting and signing happen in one go, so the wallet opens once.
 */
export async function signIn(deps: SignInDeps): Promise<SignInResult> {
  const { wallet, api, tokens, waitForForeground, onStep } = deps
  try {
    onStep?.('preparing')
    const input = await api.auth.nonce()

    onStep?.('signing')
    const output = (await connectAndSign(wallet, input)) ?? (await signAsMessage(wallet, input, waitForForeground))
    if (!output) return cancelled()

    onStep?.('checking')
    // The wallet answers a moment before we are back in front, and Android blocks the network until then.
    await waitForForeground()
    const { token, tier, flairs } = await verify(api, { input, output })
    await tokens.set(token)
    return { status: 'signed-in', address: output.account.address, tier, flairs }
  } catch (error) {
    return toResult(error)
  }
}

/**
 * The network can take a moment to come back too, so try again when the server was never reached.
 * Safe to repeat: the server accepts each sign-in only once, and nobody has to sign again.
 */
async function verify(api: SignInDeps['api'], body: { input: SignInInput; output: SignInOutput }) {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await api.auth.verify(body)
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'NETWORK')) throw error
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
  return api.auth.verify(body)
}

/** Null when the wallet cannot sign in this way. */
async function connectAndSign(wallet: ThermalWallet, input: SignInInput): Promise<SignInOutput | null> {
  if (!wallet.signIn) return null
  // Wallets may silently refuse a saved connection, and that looks like the user said no. A fresh one always asks.
  await wallet.disconnect().catch(() => undefined)
  try {
    const signed = await wallet.signIn({ ...input })
    return {
      account: { address: signed.address, publicKey: toBase64(signed.publicKey) },
      signedMessage: toBase64(signed.signedMessage),
      signature: toBase64(signed.signature),
    }
  } catch (error) {
    if (error instanceof WalletError && error.code === 'unsupported') return null
    throw error
  }
}

/** For wallets without sign-in support: connect, then sign the same text. Null when the user left in between. */
async function signAsMessage(
  wallet: ThermalWallet,
  input: SignInInput,
  waitForForeground: () => Promise<boolean>,
): Promise<SignInOutput | null> {
  if (!(await waitForForeground())) return null
  const { address } = (await wallet.restore().catch(() => null)) ?? (await wallet.connect())
  if (!(await waitForForeground())) return null

  // Same library as the server, so both sides build the same bytes.
  const message = createSignInMessage({ ...input, address })
  const signed = await wallet.signMessage(address, message)
  if (signed.length < SIGNATURE_BYTES) throw new WalletError('failed', { message: 'The wallet returned no signature' })
  return {
    account: { address },
    signedMessage: toBase64(message),
    signature: toBase64(signed.slice(-SIGNATURE_BYTES)),
    fallback: true,
  }
}

const cancelled = (): SignInResult => ({ status: 'cancelled', message: copy.signIn.cancelled })

function toResult(error: unknown): SignInResult {
  if (error instanceof ApiError) return { status: 'failed', code: error.code, message: error.message }
  const code = error instanceof WalletError ? error.code : 'failed'
  switch (code) {
    case 'cancelled':
    case 'not-authorized':
      return cancelled()
    case 'no-wallet':
      return { status: 'no-wallet', message: copy.signIn.noWallet }
    case 'session-closed':
      return { status: 'failed', code, message: copy.signIn.sessionClosed }
    case 'no-response':
      return { status: 'failed', code, message: copy.signIn.noResponse }
    default:
      return { status: 'failed', code, message: copy.signIn.walletProblem }
  }
}
