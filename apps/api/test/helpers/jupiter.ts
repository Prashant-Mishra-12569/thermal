import {
  address,
  appendTransactionMessageInstruction,
  appendTransactionMessageInstructions,
  blockhash,
  compileTransaction,
  createTransactionMessage,
  decompileTransactionMessage,
  getCompiledTransactionMessageDecoder,
  getBase64EncodedWireTransaction,
  getTransactionDecoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type SignatureBytes,
  type Transaction,
} from '@solana/kit';
import type { Logger } from '../../src/lib/logger.js';
import { createJupiter } from '../../src/services/jupiter.js';
import type { TestWallet } from './wallet.js';

/** A well-formed signature, as Jupiter returns it. */
export const SIGNATURE = '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';
const MEMO = address('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const SIGNER = 2;
let nonce = 0;

/** A real unsigned v0 transaction. With a payer, the taker is the second signer, as in market maker orders. */
export function buildTransaction(taker: string, payer = taker): string {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(payer), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: blockhash('GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT4Zkd3EittNR1W'), lastValidBlockHeight: 1000n },
        m,
      ),
    (m) =>
      appendTransactionMessageInstruction(
        {
          programAddress: MEMO,
          accounts: [{ address: address(taker), role: SIGNER }],
          data: new TextEncoder().encode(`swap ${nonce++}`),
        },
        m,
      ),
  );
  return getBase64EncodedWireTransaction(compileTransaction(message));
}

export const decode = (wire: string): Transaction => getTransactionDecoder().decode(Buffer.from(wire, 'base64'));

/** What a wallet returns from signTransactions. `as` puts the signature in another account's place. */
export function signTransaction(wallet: TestWallet, wire: string, as = wallet.address): string {
  const tx = decode(wire);
  const signature = new Uint8Array(wallet.sign(Uint8Array.from(tx.messageBytes))) as SignatureBytes;
  return getBase64EncodedWireTransaction({ ...tx, signatures: { ...tx.signatures, [address(as)]: signature } } as Transaction);
}

type Reply = { status: number; body: unknown };

/** Fake Jupiter behind the real client. Values the input at `state.prices`, its own second source. */
export function fakeJupiter(logger: Logger) {
  const calls: { url: URL; headers: Record<string, string>; body: any }[] = [];
  const state = {
    prices: {} as Record<string, { usd: number; decimals: number }>,
    /** Changes to the normal order reply. */
    order: {} as Record<string, unknown>,
    /** Another HTTP reply for orders. */
    orderReply: null as Reply | null,
    execute: async (): Promise<Reply> => ({
      status: 200,
      body: { status: 'Success', signature: SIGNATURE, code: 0, totalOutputAmount: '990000' },
    }),
  };
  let id = 0;

  const fetchFake = async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ url, headers: init.headers as Record<string, string>, body });
    const json = (reply: Reply) => new Response(JSON.stringify(reply.body), { status: reply.status });
    if (url.pathname.endsWith('/execute')) {
      // Like the real fetch: the signal ends a request that gets no answer.
      const aborted = new Promise<never>((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
      return json(await Promise.race([state.execute(), aborted]));
    }
    if (state.orderReply) return json(state.orderReply);
    const q = Object.fromEntries(url.searchParams) as Record<string, string>;
    const price = state.prices[q.inputMint!]!;
    const inUsdValue = (Number(q.amount) / 10 ** price.decimals) * price.usd;
    return json({
      status: 200,
      body: {
        requestId: `request-${++id}`,
        inputMint: q.inputMint,
        outputMint: q.outputMint,
        inAmount: q.amount,
        outAmount: '1000000',
        taker: q.taker ?? null,
        router: 'metis',
        // Without a taker, Jupiter only quotes.
        transaction: q.taker ? buildTransaction(q.taker) : null,
        lastValidBlockHeight: '1000',
        inUsdValue,
        outUsdValue: inUsdValue * 0.997,
        priceImpact: -0.05,
        feeBps: 10,
        signatureFeeLamports: 5000,
        signatureFeePayer: q.taker,
        prioritizationFeeLamports: 5000,
        prioritizationFeePayer: q.taker,
        rentFeeLamports: 0,
        rentFeePayer: q.taker,
        ...state.order,
      },
    });
  };

  return {
    service: createJupiter({ apiKey: 'jup-key-value', logger, fetch: fetchFake as unknown as typeof fetch, executeTimeoutMs: 2_000 }),
    calls,
    state,
    orders: () => calls.filter((c) => c.url.pathname.endsWith('/order')),
    executes: () => calls.filter((c) => c.url.pathname.endsWith('/execute')),
  };
}

export const LIGHTHOUSE = address('L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95');
export const COMPUTE_BUDGET = address('ComputeBudget111111111111111111111111111111');

/** SetComputeUnitLimit and SetComputeUnitPrice, as wallets add them. */
export function budgetSteps(units: number, microLamports: bigint) {
  const limit = new Uint8Array(5);
  limit[0] = 2;
  new DataView(limit.buffer).setUint32(1, units, true);
  const price = new Uint8Array(9);
  price[0] = 3;
  new DataView(price.buffer).setBigUint64(1, microLamports, true);
  return [
    { programAddress: COMPUTE_BUDGET, data: limit },
    { programAddress: COMPUTE_BUDGET, data: price },
  ];
}

type Step = Parameters<typeof appendTransactionMessageInstruction>[0];

/**
 * What Phantom returns from signTransactions: the same steps, with its own network fee and a Lighthouse check
 * added, compiled again and signed. `change` edits the steps before compiling, to make a copy that is not fine.
 */
export function walletCopy(
  wallet: TestWallet,
  wire: string,
  {
    units = 400_000,
    microLamports = 1_000n,
    change = (steps: Step[]) => steps,
    blockhash: newBlockhash,
  }: { units?: number; microLamports?: bigint; change?: (steps: Step[]) => Step[]; blockhash?: string } = {},
): string {
  const decompiled = decompileTransactionMessage(getCompiledTransactionMessageDecoder().decode(decode(wire).messageBytes));
  const check: Step = {
    programAddress: LIGHTHOUSE,
    accounts: [{ address: address(wallet.address), role: 0 }],
    data: new Uint8Array([4, 1, 2, 3]),
  };
  const steps = change([...budgetSteps(units, microLamports), ...(decompiled.instructions as Step[]), check]);
  const lifetime = decompiled.lifetimeConstraint as { blockhash: string };
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(wallet.address), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: blockhash(newBlockhash ?? lifetime.blockhash), lastValidBlockHeight: 1000n },
        m,
      ),
    (m) => appendTransactionMessageInstructions(steps, m),
  );
  return signTransaction(wallet, getBase64EncodedWireTransaction(compileTransaction(message)));
}
