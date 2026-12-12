import { createSignInMessage } from '@solana/wallet-standard-util'
import { fromUint8Array as toBase64 } from 'js-base64'
import type { ApiClient } from '@/src/api/client'
import { ApiError } from '@/src/api/errors'
import type { SignInInput, SignInOutput, SignInSession } from '@/src/api/schemas'
import type { TokenStore } from '@/src/api/token-store'
import { copy } from '@/src/copy/strings'
import { WalletError, type ThermalWallet, type WalletErrorCode } from './types'

const SIGNATURE_BYTES = 64

export type SignInStep = 'connecting' | 'preparing' | 'signing' | 'checking'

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
 * The server needs the address before it issues a nonce, so a first sign-in opens the wallet twice: connect, then sign.
 */
export async function signIn(deps: SignInDeps): Promise<SignInResult> {
  const { wallet, api, tokens, waitForForeground, onStep } = deps
  let usedSavedConnection = false

  try {
    const saved = await wallet.restore().catch(() => null)
    usedSavedConnection = saved !== null
    if (!saved) onStep?.('connecting')
    const { address } = saved ?? (await wallet.connect())
    if (!(await waitForForeground())) return cancelled()

    onStep?.('preparing')
    const input = await api.auth.nonce(address)

    onStep?.('signing')
    const output = await askWallet(wallet, address, input, waitForForeground)
    if (!output) return cancelled()
    if (output.account.address !== address) {
      return { status: 'failed', code: 'ACCOUNT_CHANGED', message: copy.signIn.accountChanged }
    }

    onStep?.('checking')
    const { token, tier, flairs } = await api.auth.verify({ input, output })
    await tokens.set(token)
    return { status: 'signed-in', address, tier, flairs }
  } catch (error) {
    // A saved connection the wallet no longer accepts would fail every time, so the next try must start fresh.
    if (usedSavedConnection && error instanceof WalletError && !KEEPS_CONNECTION.has(error.code)) {
      await wallet.disconnect().catch(() => undefined)
    }
    return toResult(error)
  }
}

const KEEPS_CONNECTION = new Set<WalletErrorCode>(['cancelled', 'session-closed'])

/** Signs the server's request. Null when the user left the app between the two attempts. */
async function askWallet(
  wallet: ThermalWallet,
  address: string,
  input: SignInInput,
  waitForForeground: () => Promise<boolean>,
): Promise<SignInOutput | null> {
  if (wallet.signIn) {
    try {
      const signed = await wallet.signIn({ ...input })
      return {
        account: { address: signed.address, publicKey: toBase64(signed.publicKey) },
        signedMessage: toBase64(signed.signedMessage),
        signature: toBase64(signed.signature),
      }
    } catch (error) {
      if (!(error instanceof WalletError && error.code === 'unsupported')) throw error
      if (!(await waitForForeground())) return null
    }
  }

  // Same library as the server, so both sides build the same bytes.
  const message = createSignInMessage(input)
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
