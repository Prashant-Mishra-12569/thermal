import { getBase58Decoder, getTransactionDecoder } from '@solana/kit'
import { MAX_BUY_USD } from '@thermal/shared/limits'
import { SKR_MINT, USDC_MINT, WSOL_MINT } from '@thermal/shared/mints'
import { fromUint8Array as toBase64, toUint8Array as fromBase64 } from 'js-base64'
import type { ApiClient } from '@/src/api/client'
import { ApiError } from '@/src/api/errors'
import type { ExecuteResult, Order, OrderRequest, PayToken } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import type { UnsureBuy } from '@/src/state/app-store'
import { WalletError, type SigningWallet, type WalletErrorCode } from '@/src/wallet/types'

export const PAY_MINTS: Record<PayToken, string> = { SOL: WSOL_MINT, USDC: USDC_MINT, SKR: SKR_MINT }

/** An order with the phone's time when it arrived. */
export interface Quote {
  order: Order
  /** Epoch ms. */
  at: number
}

// A Solana transaction can only land for about a minute after it was prepared.
const MAX_QUOTE_AGE_MS = 50_000
const RETRY_DELAYS_MS = [500, 1500]
/** No more resends after this long. */
const GIVE_UP_AFTER_MS = 60_000
/** After this long, a sent buy has either gone through or never will. */
export const SETTLED_AFTER_MS = 120_000

/** True when this price must not be used any more. */
export function isExpired({ order, at }: Quote, now: number): boolean {
  const age = now - at
  // Below zero means the phone's clock was changed.
  if (age < 0 || age >= MAX_QUOTE_AGE_MS) return true
  const ends = (order.expiresAt ?? 0) * 1000
  // An order that looks expired on arrival means the phone's clock is fast, so only its age counts.
  // The server checks the time again before it sends anything.
  return ends > at && now >= ends
}

/** True when the order is for exactly what the user picked. */
export function matches({ order }: Quote, pick: OrderRequest): boolean {
  if (order.in.mint !== PAY_MINTS[pick.payWith] || order.out.mint !== pick.outputMint) return false
  // Token prices differ a little between sources. A bigger gap means something is wrong.
  return order.in.usd === null || Math.abs(order.in.usd - pick.usd) <= Math.max(0.05, pick.usd * 0.1)
}

/** 'sending' starts right before the point of no return. */
export type BuyStep = 'signing' | 'sending'

/** Every `message` is ready to show. */
export type BuyResult =
  | { status: 'success'; signature: string; outAmount: string | null }
  /** It may have gone through or still can. Never shown as a success or a failure. */
  | { status: 'unknown'; signature: string | null }
  /** It was sent and did not go through. */
  | { status: 'failed'; signature: string | null; message: string }
  /** Nothing was sent. */
  | { status: 'stopped'; reason: StopReason; message: string }

export type StopReason =
  | 'cancelled'
  | 'expired'
  /** Signed, but the user did not come back to the app in time. */
  | 'away'
  | 'mismatch'
  | 'busy'
  /** An earlier buy is still not confirmed. */
  | 'unsure'
  | 'no-wallet'
  | 'reconnect'
  | 'wrong-account'
  | 'wallet'
  | 'server'

export interface BuyRequest {
  /** The quote on screen when the user held the button. */
  quote: Quote
  pick: OrderRequest
  symbol: string | null
  /** The signed-in wallet. */
  address: string
  onStep?: (step: BuyStep) => void
}

export interface BuyerDeps {
  wallet: Pick<SigningWallet, 'signTransaction' | 'signAndSendTransaction'>
  api: { swap: Pick<ApiClient['swap'], 'execute' | 'sent'> }
  /** Resolves true once our app is in front again, false if the user went elsewhere. */
  waitForForeground: () => Promise<boolean>
  /** Remembers a buy that was sent but not confirmed, also after the app was closed. */
  unsure: { get(): UnsureBuy | null; set(buy: UnsureBuy | null): void }
  /** Epoch ms. */
  now?: () => number
}

export interface Buyer {
  buy(request: BuyRequest): Promise<BuyResult>
}

/** With these the server knows the order and says it never sent it, so nothing was bought. */
const NEVER_SENT = new Set(['BAD_TRANSACTION', 'TRANSACTION_CHANGED', 'BAD_SIGNATURE', 'ORDER_EXPIRED'])
/** These only turn down one request. They prove nothing when an earlier one may have arrived. */
const TURNED_DOWN = new Set(['NOT_CONFIGURED', 'UNAUTHORIZED', 'RATE_LIMITED', 'VALIDATION_ERROR'])
// Every other error after signing could hide a real buy.

/** The wallet stopped before it could send anything. Any other wallet error may come after it sent the buy. */
const WALLET_SENT_NOTHING = new Set<WalletErrorCode>([
  'cancelled',
  'not-authorized',
  'wrong-account',
  'no-wallet',
  'unsupported',
  'no-response',
])
/** How often to ask how a buy the wallet sent went. The server watches the chain for a while each time. */
const ASK_SENT_TIMES = 3

const lostConnection = (error: unknown) =>
  error instanceof ApiError && (error.code === 'NETWORK' || error.code === 'TIMEOUT' || error.status >= 500)

/**
 * Buys once. Make one buyer for the whole app: it is what stops two buys at the same time.
 *
 * Never throws, and never asks for a second signature. Only the very same signed order may be sent again, when
 * the connection was lost: the server sends each order once and answers a repeat with the first result.
 */
export function createBuyer({ wallet, api, waitForForeground, unsure, now = () => Date.now() }: BuyerDeps): Buyer {
  let running = false
  const used = new Set<string>()

  return {
    async buy(request) {
      const { quote, pick } = request
      const { order } = quote
      if (running) return stopped('busy', copy.buy.nothingSent(copy.buy.busy))
      if (unsure.get()) return stopped('unsure', copy.buy.nothingSent(copy.buy.unsureTitle))
      if (order.problem || !order.transaction) return stopped('server', order.problem?.message ?? copy.buy.noQuote)
      if (pick.usd > MAX_BUY_USD) return stopped('mismatch', copy.buy.amount.tooLarge)
      if (!matches(quote, pick)) return stopped('mismatch', copy.buy.nothingSent(copy.buy.mismatch))
      if (used.has(order.requestId) || isExpired(quote, now())) return expired()

      running = true
      used.add(order.requestId)
      try {
        return order.send === 'wallet'
          ? await walletSends(request, order.requestId, order.transaction)
          : await signAndSend(request, order.requestId, order.transaction)
      } finally {
        running = false
      }
    },
  }

  async function signAndSend(
    { quote, pick, symbol, address, onStep }: BuyRequest,
    requestId: string,
    transaction: string,
  ): Promise<BuyResult> {
    let signed: Uint8Array
    let signature: string | null
    try {
      onStep?.('signing')
      signed = await wallet.signTransaction(address, fromBase64(transaction))
      signature = readSignature(signed, address)
    } catch (error) {
      return notSigned(error)
    }
    // The wallet answers a moment before we are back in front, and Android blocks the network until then.
    if (!(await waitForForeground())) return stopped('away', copy.buy.away)
    if (isExpired(quote, now())) return expired()

    // From here on the buy may go through, whatever happens to the app or the network.
    const record: UnsureBuy = { address, mint: pick.outputMint, symbol, usd: pick.usd, signature, at: now() }
    unsure.set(record)
    onStep?.('sending')
    const answer = await send({ requestId, signedTransaction: toBase64(signed) })
    if (answer instanceof ApiError) {
      unsure.set(null)
      if (answer.code === 'ORDER_EXPIRED') return expired()
      // Some wallets add safety instructions of their own.
      if (answer.code === 'TRANSACTION_CHANGED') return stopped('wallet', copy.buy.changed)
      return stopped('server', copy.buy.nothingSent(answer.message))
    }

    signature = answer?.signature ?? signature
    if (answer?.status === 'success' && signature) {
      unsure.set(null)
      return { status: 'success', signature, outAmount: answer.outAmount }
    }
    if (answer?.status === 'failed') {
      unsure.set(null)
      return { status: 'failed', signature, message: answer.problem?.message ?? copy.buy.failed }
    }
    // Counts from now, because it may have been sent again just now.
    unsure.set({ ...record, signature, at: now() })
    return { status: 'unknown', signature }
  }

  /**
   * The user is the only signer, so the wallet signs and sends the buy itself. It may add its own safety steps,
   * as Phantom does, and the server never sees or sends the transaction. It only watches the chain for us.
   */
  async function walletSends(
    { pick, symbol, address, onStep }: BuyRequest,
    requestId: string,
    transaction: string,
  ): Promise<BuyResult> {
    // The wallet may send it the moment the user agrees, so it is remembered before the wallet opens.
    const record: UnsureBuy = { address, mint: pick.outputMint, symbol, usd: pick.usd, signature: null, at: now() }
    unsure.set(record)
    let signature: string
    try {
      onStep?.('signing')
      signature = await wallet.signAndSendTransaction(address, fromBase64(transaction))
    } catch (error) {
      if (error instanceof WalletError && WALLET_SENT_NOTHING.has(error.code)) {
        unsure.set(null)
        return notSigned(error)
      }
      unsure.set({ ...record, at: now() })
      return { status: 'unknown', signature: null }
    }
    unsure.set({ ...record, signature, at: now() })
    // The wallet answers a moment before we are back in front, and Android blocks the network until then.
    if (!(await waitForForeground())) return { status: 'unknown', signature }

    onStep?.('sending')
    for (let asked = 1; ; asked++) {
      const answer = await ask(() => api.swap.sent({ requestId, signature }), new Set())
      if (answer instanceof ApiError || answer === null) return { status: 'unknown', signature }
      if (answer.status === 'success') {
        unsure.set(null)
        return { status: 'success', signature, outAmount: answer.outAmount }
      }
      if (answer.status === 'failed') {
        unsure.set(null)
        return { status: 'failed', signature, message: answer.problem?.message ?? copy.buy.failed }
      }
      if (asked >= ASK_SENT_TIMES) return { status: 'unknown', signature }
      if (!(await waitForForeground())) return { status: 'unknown', signature }
    }
  }

  /** The server's answer, its refusal when it surely sent nothing, or null when we can't tell. */
  function send(body: Parameters<ApiClient['swap']['execute']>[0]): Promise<ExecuteResult | ApiError | null> {
    return ask(() => api.swap.execute(body), NEVER_SENT)
  }

  /** The answer, an error in `final` or one that turned the first try down, or null when we can't tell. */
  async function ask(
    call: () => Promise<ExecuteResult>,
    final: ReadonlySet<string>,
  ): Promise<ExecuteResult | ApiError | null> {
    const started = now()
    for (let tries = 0; ; tries++) {
      try {
        return await call()
      } catch (error) {
        if (error instanceof ApiError) {
          if (final.has(error.code) || (tries === 0 && TURNED_DOWN.has(error.code))) return error
        }
        const delay = RETRY_DELAYS_MS[tries]
        if (!lostConnection(error) || delay === undefined || now() - started >= GIVE_UP_AFTER_MS) return null
        // It may or may not have arrived. The very same order gets us the answer, and can't buy twice.
        await new Promise((resolve) => setTimeout(resolve, delay))
        if (!(await waitForForeground())) return null
      }
    }
  }
}

/**
 * The transaction id, or null when someone else signs first and the id is not known yet. Throws when this
 * wallet did not sign.
 */
function readSignature(signed: Uint8Array, address: string): string | null {
  const signatures = Object.entries(getTransactionDecoder().decode(signed).signatures)
  if (!signatures.some(([signer, bytes]) => signer === address && bytes)) {
    throw new WalletError('failed', { message: 'The wallet returned the transaction without its signature' })
  }
  const first = signatures[0]?.[1]
  return first ? getBase58Decoder().decode(first) : null
}

const stopped = (reason: StopReason, message: string): BuyResult => ({ status: 'stopped', reason, message })
const expired = () => stopped('expired', `${copy.buy.nothingSent(copy.buy.expired)} ${copy.buy.freshQuote}`)

function notSigned(error: unknown): BuyResult {
  const { nothingSent } = copy.buy
  switch (error instanceof WalletError ? error.code : 'failed') {
    case 'cancelled':
      return stopped('cancelled', copy.buy.cancelled)
    case 'not-authorized':
      return stopped('reconnect', copy.buy.reconnect)
    case 'wrong-account':
      return stopped('wrong-account', copy.buy.wrongAccount)
    case 'no-wallet':
      return stopped('no-wallet', copy.signIn.noWallet)
    case 'unsupported':
      return stopped('wallet', copy.buy.unsupported)
    case 'session-closed':
      return stopped('wallet', nothingSent(copy.buy.sessionClosed))
    case 'no-response':
      return stopped('wallet', nothingSent(copy.buy.noResponse))
    default:
      return stopped('wallet', nothingSent(copy.buy.walletProblem))
  }
}
