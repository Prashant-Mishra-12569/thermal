import {
  address,
  appendTransactionMessageInstruction,
  compileTransaction,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionDecoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  AccountRole,
  type SignatureBytes,
} from '@solana/kit'
import type { Order } from '@/src/api/schemas'
import { PAY_MINTS } from './buy'

/** Test data only. */
export const ME = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
export const MAKER = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
export const MINT = 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL'

/** A real transaction, unsigned, that `payer` pays for and this wallet signs. */
export function unsignedTransaction(payer = ME): string {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(payer), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash({ blockhash: address(MINT) as never, lastValidBlockHeight: 100n }, m),
    (m) =>
      appendTransactionMessageInstruction(
        {
          programAddress: address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),
          accounts: [{ address: address(ME), role: AccountRole.WRITABLE_SIGNER }],
        },
        m,
      ),
  )
  return Buffer.from(getTransactionEncoder().encode(compileTransaction(message))).toString('base64')
}

/** Adds a signature for `signer`, like a wallet does. Nobody checks it here. */
export function sign(transaction: Uint8Array, signer = ME, fill = 9): Uint8Array {
  const decoded = getTransactionDecoder().decode(transaction)
  const signatures = { ...decoded.signatures, [signer]: new Uint8Array(64).fill(fill) as SignatureBytes }
  return new Uint8Array(getTransactionEncoder().encode({ ...decoded, signatures }))
}

export const SIGNATURE = getBase58Decoder().decode(new Uint8Array(64).fill(9))

export function order(over: Partial<Order> = {}): Order {
  return {
    requestId: 'order-1',
    transaction: unsignedTransaction(),
    in: { mint: PAY_MINTS.SOL, symbol: 'SOL', amount: '0.05', usd: 10.02 },
    out: { mint: MINT, amount: '11.87' },
    priceImpactPct: -0.12,
    feeUsd: 0.004,
    expiresAt: null,
    problem: null,
    ...over,
  }
}
