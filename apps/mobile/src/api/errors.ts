import { copy } from '@/src/copy/strings'

/** Codes the server sends, then codes the app adds for failures that never reached it. */
export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'NONCE_INVALID'
  | 'DOMAIN_MISMATCH'
  | 'CHAIN_MISMATCH'
  | 'BAD_SIGNATURE'
  | 'FORBIDDEN'
  | 'GHOST_MODE'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'NOT_AVAILABLE'
  | 'UPSTREAM_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL'
  | 'TOKEN_NOT_FOUND'
  | 'INVALID_TOKEN'
  | 'AMOUNT_TOO_SMALL'
  | 'AMOUNT_TOO_LARGE'
  | 'SAME_TOKEN'
  | 'NO_ROUTE'
  | 'BUSY'
  | 'PRICE_UNAVAILABLE'
  | 'SWAP_UNAVAILABLE'
  | 'ORDER_NOT_FOUND'
  | 'ORDER_EXPIRED'
  | 'BAD_TRANSACTION'
  | 'TRANSACTION_CHANGED'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_ENDED'
  | 'ROOM_FULL'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'BAD_RESPONSE'
  | 'NOT_CONFIGURED'

// Anything not listed is our fault, so it gets the "our side" words.
const MESSAGES = new Map<string, string>([
  ['UNAUTHORIZED', copy.errors.signInAgain],
  ['NONCE_INVALID', copy.errors.signInExpired],
  ['BAD_SIGNATURE', copy.errors.badSignature],
  ['RATE_LIMITED', copy.errors.tooMany],
  ['NOT_FOUND', copy.errors.notFound],
  ['GHOST_MODE', copy.errors.ghostMode],
  ['NOT_AVAILABLE', copy.errors.notAvailable],
  ['TOKEN_NOT_FOUND', copy.errors.tokenNotFound],
  ['INVALID_TOKEN', copy.errors.invalidToken],
  ['AMOUNT_TOO_SMALL', copy.buy.amount.tooSmall],
  ['AMOUNT_TOO_LARGE', copy.buy.amount.tooLarge],
  ['SAME_TOKEN', copy.errors.sameToken],
  ['NO_ROUTE', copy.errors.noRoute],
  ['BUSY', copy.errors.busy],
  ['PRICE_UNAVAILABLE', copy.errors.priceUnavailable],
  ['SWAP_UNAVAILABLE', copy.errors.swapUnavailable],
  ['ORDER_NOT_FOUND', copy.errors.orderGone],
  ['ORDER_EXPIRED', copy.buy.expired],
  ['BAD_TRANSACTION', copy.buy.walletProblem],
  ['TRANSACTION_CHANGED', copy.errors.transactionChanged],
  ['ROOM_NOT_FOUND', copy.errors.roomNotFound],
  ['ROOM_ENDED', copy.errors.roomEnded],
  ['ROOM_FULL', copy.errors.roomFull],
  ['NETWORK', copy.errors.unreachable],
  ['TIMEOUT', copy.errors.timeout],
])

/** Friendly words for any error code, known or not. */
export function messageForCode(code: string): string {
  return MESSAGES.get(code) ?? copy.states.unknownError
}

/** The only error the API client throws. `message` is always safe to show. */
export class ApiError extends Error {
  // A newer server may send codes this build does not know.
  readonly code: ApiErrorCode | (string & {})
  /** HTTP status, or 0 when there was no response. */
  readonly status: number
  readonly retryAfterSec: number | undefined

  constructor(
    code: ApiErrorCode | (string & {}),
    options: { status?: number; retryAfterSec?: number; cause?: unknown } = {},
  ) {
    super(messageForCode(code), { cause: options.cause })
    this.name = 'ApiError'
    this.code = code
    this.status = options.status ?? 0
    this.retryAfterSec = options.retryAfterSec
  }
}
