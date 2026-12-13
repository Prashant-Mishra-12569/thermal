import type { SignInInput } from '@/src/api/schemas'

export type WalletErrorCode =
  /** The user closed the request or said no. Not a failure. */
  | 'cancelled'
  /** The user refused to connect, or the wallet no longer accepts a saved connection. */
  | 'not-authorized'
  /** The user connected another account than the one that signed in. */
  | 'wrong-account'
  | 'no-wallet'
  /** The wallet cannot do this kind of request. */
  | 'unsupported'
  | 'session-closed'
  /** A wallet was asked to open but never answered. */
  | 'no-response'
  | 'failed'

export class WalletError extends Error {
  readonly code: WalletErrorCode

  constructor(code: WalletErrorCode, options: { message?: string; cause?: unknown } = {}) {
    super(options.message ?? code, { cause: options.cause })
    this.name = 'WalletError'
    this.code = code
  }
}

export interface WalletSignInResult {
  address: string
  publicKey: Uint8Array
  signedMessage: Uint8Array
  signature: Uint8Array
}

/** What sign-in needs from a wallet. Implementations only throw WalletError. */
export interface ThermalWallet {
  /** The saved connection. Never opens the wallet. */
  restore(): Promise<{ address: string } | null>
  connect(): Promise<{ address: string }>
  /** Left out when the wallet is known not to support it. */
  signIn?(input: SignInInput): Promise<WalletSignInResult>
  /** Returns the message with its 64-byte signature at the end. */
  signMessage(address: string, message: Uint8Array): Promise<Uint8Array>
  /** Forgets the saved connection. Never opens the wallet. */
  disconnect(): Promise<void>
}

/** What buying needs on top. */
export interface SigningWallet extends ThermalWallet {
  /**
   * Signs without sending, so nothing can move until the result is sent somewhere. Asks to connect first when
   * the saved connection is gone or belongs to another account.
   */
  signTransaction(address: string, transaction: Uint8Array): Promise<Uint8Array>
  /**
   * The wallet signs and sends it itself, and may add its own safety steps first. Returns the transaction id
   * (base58). Asks to connect first, like `signTransaction`.
   */
  signAndSendTransaction(address: string, transaction: Uint8Array): Promise<string>
}
