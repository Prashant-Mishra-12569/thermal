import {
  getCompiledTransactionMessageDecoder,
  address as toAddress,
  getBase58Decoder,
  getBase64EncodedWireTransaction,
  getPublicKeyFromAddress,
  getTransactionDecoder,
  verifySignature,
  type SignatureBytes,
  type Transaction,
} from '@solana/kit';
import { MAX_BUY_USD, MIN_BUY_USD, NATIVE_SOL_ADDRESS, SOL_DECIMALS, usdToBaseUnits } from '@thermal/shared';
import { shortAddress } from '../lib/address.js';
import { ceilUnits, fromBaseUnits } from '../lib/amount.js';
import { TtlCache } from '../lib/cache.js';
import { ApiError } from '../lib/errors.js';
import { errorFields, type Logger } from '../lib/logger.js';
import { within } from '../lib/timeout.js';
import type { ChainService } from './chain.js';
import { JupiterError, type JupiterOrder, type JupiterService, type SendResult } from './jupiter.js';
import { checkWalletCopy, lookupTablesOf } from './wallet-copy.js';
import { PAY_TOKENS, type PayPrices, type PayPriceService, type PayToken } from './pay.js';

/** Our price and Jupiter's may differ this much. More means that one of them is wrong. */
const PRICE_DRIFT = 0.05;
/** Room over the cap for small price differences between the two sources, so that a $100 buy works. */
const CAP_DRIFT = 0.02;
/** A route transaction stays valid for about 120 blocks after we get it, roughly 50 seconds. */
const ORDER_TTL_SEC = 50;
/** Market makers set their own time, about a minute. */
const MAX_TTL_SEC = 120;
/**
 * Counted from the order. An order is sent within 2 minutes and settles within 90 seconds, so a result can
 * be asked for again for at least 10 minutes.
 */
const KEEP_MS = 15 * 60_000;
const MAX_ORDERS = 10_000;
const ANSWER_WITHIN_MS = 30_000;
/** How often to look on chain, and send again, for a buy that a wallet changed and we sent ourselves. */
const WATCH_EVERY_MS = 2_000;
/** The longest a changed copy is sent again. The network tells sooner when its blockhash can no longer be used. */
const WATCH_AT_MOST_MS = 90_000;
/** Market makers sign after the user, so their orders can only be sent through Jupiter, and wallets may not change them. */
const EXCLUDED_ROUTERS = ['jupiterz'];
const MESSAGES = {
  NOT_ENOUGH_SOL_FOR_FEES: 'You need a little more SOL to pay the network fee.',
  CANNOT_BUILD: "We couldn't prepare this buy right now. Please try again.",
  ORDER_EXPIRED: 'This quote expired before the buy went through. Nothing was bought. Please try again.',
  PRICE_MOVED: 'The price changed before the buy went through. Nothing was bought. Please try again.',
  NOT_ACCEPTED: "This buy couldn't be sent. Nothing was bought. Please try again.",
  SWAP_FAILED: "The buy didn't go through and nothing was bought. You may have paid a small network fee.",
  BUSY: 'Too many buys right now. Nothing was bought. Please try again in a moment.',
  STATUS_UNKNOWN: "We couldn't confirm this buy yet. Check your wallet before you try again, so you don't buy twice.",
} as const;

export interface Problem {
  code: keyof typeof MESSAGES | 'NOT_ENOUGH_FUNDS';
  message: string;
}
const problem = (code: keyof typeof MESSAGES): Problem => ({ code, message: MESSAGES[code] });

export interface OrderResult {
  requestId: string;
  /** Base64, for the wallet to sign unchanged. Null when there is a problem. */
  transaction: string | null;
  in: { mint: string; symbol: PayToken; amount: string; usd: number };
  out: { mint: string; amount: string };
  /** Percentage points; negative means worse than the market price. */
  priceImpactPct: number | null;
  /** Route fee plus the network costs this wallet pays. */
  feeUsd: number | null;
  /** Unix seconds. */
  expiresAt: number | null;
  problem: Problem | null;
}

export interface ExecuteResult {
  status: 'success' | 'failed' | 'unknown';
  signature: string | null;
  outAmount: string | null;
  problem: Problem | null;
}

interface StoredOrder {
  transaction: Transaction;
  expiresAt: number;
  /** The blockhash of what was sent, to tell when it can no longer land. Null when not known. */
  blockhash: string | null;
  outDecimals: number;
  /** Set once, right before the order is sent. */
  sent?: { result: Promise<SendResult>; signature: string | null };
  reported?: boolean;
}

export interface SwapService {
  order(wallet: string, request: { payWith: PayToken; outputMint: string; usd: number }): Promise<OrderResult>;
  execute(wallet: string, request: { requestId: string; signedTransaction: string }): Promise<ExecuteResult>;
}

export interface SwapDeps {
  jupiter: JupiterService;
  chain: ChainService;
  prices: PayPriceService;
  logger: Logger;
  /** Epoch ms. */
  now: () => number;
  /** Runs once after a successful buy, in the background. */
  onBuy?: (wallet: string) => Promise<void> | void;
  answerWithinMs?: number;
  watchEveryMs?: number;
}

const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;
/** The recent blockhash a transaction depends on. The network is asked about it directly, rather than trusting an end height. */
const blockhashOf = (tx: Transaction): string | null => {
  try {
    return getCompiledTransactionMessageDecoder().decode(tx.messageBytes).lifetimeToken;
  } catch {
    return null;
  }
};
const sameBytes = (a: ArrayLike<number> & Iterable<number>, b: ArrayLike<number> & Iterable<number>) =>
  Buffer.from(Uint8Array.from(a)).equals(Uint8Array.from(b));

const noPrice = () =>
  new ApiError(503, 'PRICE_UNAVAILABLE', "We can't get a price we trust right now. Nothing was bought. Please try again.");
const changed = () => new ApiError(400, 'TRANSACTION_CHANGED', "This isn't the buy we prepared, so we didn't send it.");
const unavailable = () => new ApiError(502, 'SWAP_UNAVAILABLE', 'Buying is not available right now. Please try again.');

/** Null when a part is missing: a fee that is too low would be misleading. */
function feeUsd(order: JupiterOrder, wallet: string, inUsd: number, solPrice: number | null): number | null {
  if (!order.transaction || order.feeBps == null) return null;
  let lamports = 0;
  for (const [amount, payer] of [
    [order.signatureFeeLamports, order.signatureFeePayer],
    [order.prioritizationFeeLamports, order.prioritizationFeePayer],
    [order.rentFeeLamports, order.rentFeePayer],
  ] as const) {
    if (amount == null || (amount > 0 && !payer)) return null;
    if (payer === wallet) lamports += amount;
  }
  if (lamports && solPrice === null) return null;
  return round((inUsd * order.feeBps) / 10_000 + (lamports / 10 ** SOL_DECIMALS) * (solPrice ?? 0), 4);
}

export function createSwap(deps: SwapDeps): SwapService {
  const { jupiter, chain, prices, logger, now, onBuy, answerWithinMs = ANSWER_WITHIN_MS, watchEveryMs = WATCH_EVERY_MS } = deps;
  /** Keyed by wallet and request id, so an order of another wallet simply does not exist. */
  const orders = new TtlCache<StoredOrder>({ maxEntries: MAX_ORDERS, now });
  const keyOf = (wallet: string, requestId: string) => `${wallet}:${requestId}`;
  const nowSec = () => Math.floor(now() / 1000);

  /** Why Jupiter quoted a price but built no transaction. */
  async function explain(order: JupiterOrder, wallet: string, payWith: PayToken, amount: bigint): Promise<Problem> {
    const marketMaker = order.router === 'jupiterz';
    if (order.errorCode === 1) {
      const balances = await chain.getBalances(wallet);
      const have = { SOL: balances.sol, USDC: balances.usdc, SKR: balances.skr }[payWith];
      const short = have === null ? 0n : amount - have;
      // With enough for the buy itself, only the fees can be missing, and Jupiter does not say how much.
      if (have !== null && short <= 0n) return payWith === 'SOL' ? problem('NOT_ENOUGH_SOL_FOR_FEES') : problem('CANNOT_BUILD');
      const more = short > 0n ? `about ${ceilUnits(short, PAY_TOKENS[payWith].decimals, payWith === 'SOL' ? 4 : 2)} ${payWith} more` : `more ${payWith}`;
      const fees = payWith === 'SOL' ? ', plus a little for the network fee' : '';
      return { code: 'NOT_ENOUGH_FUNDS', message: `You need ${more} for this buy${fees}.` };
    }
    if (!marketMaker && (order.errorCode === 2 || order.errorCode === 3)) return problem('NOT_ENOUGH_SOL_FOR_FEES');
    return problem('CANNOT_BUILD');
  }

  /** The wallet must be a signer, or the order could never be checked when it comes back. */
  function decodeIssued(transaction: string, wallet: string): Transaction {
    try {
      const decoded = getTransactionDecoder().decode(Buffer.from(transaction, 'base64'));
      if (toAddress(wallet) in decoded.signatures) return decoded;
    } catch {
      // Reported below.
    }
    logger.error('jupiter sent a transaction we cannot use');
    throw unavailable();
  }

  async function order(
    wallet: string,
    { payWith, outputMint, usd }: { payWith: PayToken; outputMint: string; usd: number },
  ): Promise<OrderResult> {
    if (!(usd >= MIN_BUY_USD)) throw new ApiError(400, 'AMOUNT_TOO_SMALL', `The smallest buy is $${MIN_BUY_USD}.`);
    if (!(usd <= MAX_BUY_USD)) throw new ApiError(400, 'AMOUNT_TOO_LARGE', `The largest buy is $${MAX_BUY_USD}.`);
    const pay = PAY_TOKENS[payWith];
    if (outputMint === pay.mint || (payWith === 'SOL' && outputMint === NATIVE_SOL_ADDRESS)) {
      throw new ApiError(400, 'SAME_TOKEN', "You can't pay with the token you are buying.");
    }

    const [price, mint] = await Promise.all([
      prices.get().catch((): PayPrices => ({ SOL: null, USDC: null, SKR: null })),
      chain.getMint(outputMint).catch(() => {
        throw unavailable();
      }),
    ]);
    if (!mint) throw new ApiError(400, 'INVALID_TOKEN', "This isn't a token you can buy.");
    const payPrice = price[payWith];
    if (payPrice === null) throw noPrice();
    const amount = usdToBaseUnits(usd, payPrice, pay.decimals);
    if (amount <= 0n) throw noPrice();

    const request = { inputMint: pay.mint, outputMint, amount, taker: wallet, excludeRouters: EXCLUDED_ROUTERS };
    const quote = await jupiter.order(request).catch((err: unknown) => {
      if (!(err instanceof JupiterError)) throw err;
      if (err.code === 'RATE_LIMITED') throw new ApiError(503, 'BUSY', 'Too many people are buying right now. Please try again in a moment.');
      if (err.code === 'REFUSED') throw new ApiError(422, 'NO_ROUTE', "We couldn't find a way to buy this token right now.");
      throw unavailable();
    });

    const built = quote.transaction ? quote.transaction : null;
    if (
      quote.inputMint !== pay.mint ||
      quote.outputMint !== outputMint ||
      BigInt(quote.inAmount) !== amount ||
      (built && quote.taker !== wallet)
    ) {
      logger.error('jupiter quoted something else than we asked for', { payWith });
      throw unavailable();
    }
    // A second opinion on the value: protects the cap even when our own price is wrong.
    const inUsd = quote.inUsdValue ?? null;
    if (inUsd === null || Math.abs(inUsd / usd - 1) > PRICE_DRIFT || inUsd > MAX_BUY_USD * (1 + CAP_DRIFT)) {
      logger.warn('swap refused: prices disagree', { payWith, asked: usd, quoted: inUsd });
      throw noPrice();
    }

    let expiresAt: number | null = null;
    if (built) {
      const transaction = decodeIssued(built, wallet);
      const makerExpiry = Number(quote.expireAt ?? Number.NaN);
      expiresAt = makerExpiry > 0 ? Math.min(Math.floor(makerExpiry), nowSec() + MAX_TTL_SEC) : nowSec() + ORDER_TTL_SEC;
      const key = keyOf(wallet, quote.requestId);
      // An order that was sent must never be replaced by a fresh one.
      if (orders.has(key)) throw unavailable();
      const stored = {
        transaction,
        expiresAt,
        blockhash: blockhashOf(transaction),
        outDecimals: mint.decimals,
      };
      orders.set(key, stored, KEEP_MS);
    }
    const why = built ? null : await explain(quote, wallet, payWith, amount);
    logger.info('swap order', { payWith, router: quote.router, problem: why?.code ?? null });

    return {
      requestId: quote.requestId,
      transaction: built,
      in: { mint: pay.mint, symbol: payWith, amount: fromBaseUnits(amount, pay.decimals), usd: round(inUsd, 2) },
      out: { mint: outputMint, amount: fromBaseUnits(BigInt(quote.outAmount), mint.decimals) },
      priceImpactPct: quote.priceImpact == null ? null : round(quote.priceImpact, 4),
      feeUsd: feeUsd(quote, wallet, inUsd, price.SOL),
      expiresAt,
      problem: why,
    };
  }

  function decodeSigned(signedTransaction: string): Transaction {
    try {
      return getTransactionDecoder().decode(Buffer.from(signedTransaction, 'base64'));
    } catch {
      throw new ApiError(400, 'BAD_TRANSACTION', "We couldn't read the signed transaction, so we didn't send it.");
    }
  }

  /** This wallet's signature, or null when it is missing or wrong. */
  async function signatureOf(wallet: string, signed: Transaction): Promise<SignatureBytes | null> {
    const owner = toAddress(wallet);
    const signature = signed.signatures[owner] as SignatureBytes | null | undefined;
    if (!signature) return null;
    return (await verifySignature(await getPublicKeyFromAddress(owner), signature, signed.messageBytes)) ? signature : null;
  }

  /**
   * A transaction is known by the fee payer's signature. For market maker and sponsored orders that is
   * someone else, who signs later, so it is not known before Jupiter answers.
   */
  const transactionId = (wallet: string, tx: Transaction, signature: SignatureBytes): string | null =>
    Object.keys(tx.signatures)[0] === wallet ? getBase58Decoder().decode(signature) : null;

  /**
   * The transaction to send: the one we issued plus this wallet's signature. Nothing else from the request
   * is used, so our Jupiter key cannot be used to send anything we did not hand out.
   */
  async function sealed(wallet: string, issued: Transaction, signed: Transaction) {
    // Jupiter does not accept changed transactions. Those go through walletCopy.
    if (!sameBytes(signed.messageBytes, issued.messageBytes)) throw changed();
    const signature = await signatureOf(wallet, signed);
    if (!signature) throw new ApiError(400, 'BAD_SIGNATURE', "This buy isn't signed by your wallet, so we didn't send it.");
    const transaction = { ...issued, signatures: { ...issued.signatures, [toAddress(wallet)]: signature } } as Transaction;
    return {
      by: 'jupiter' as const,
      wire: getBase64EncodedWireTransaction(transaction) as string,
      signature: transactionId(wallet, issued, signature),
    };
  }

  /**
   * We have no record of this order: the server restarted, or it was long ago. It may have been sent, so
   * never send it now and never say that nothing was bought. Only the chain can tell.
   */
  async function forgotten(wallet: string, signed: Transaction): Promise<ExecuteResult> {
    const own = await signatureOf(wallet, signed);
    if (!own) throw new ApiError(404, 'ORDER_NOT_FOUND', "We don't know this quote. Please get a new one.");
    const signature = transactionId(wallet, signed, own);
    const state = signature ? await chain.getLanding(signature, null).catch(() => 'pending') : 'pending';
    logger.warn('swap order not in memory', { wallet: shortAddress(wallet), state });
    const result = { signature, outAmount: null };
    if (state === 'success') return { ...result, status: 'success', problem: null };
    if (state === 'failed') return { ...result, status: 'failed', problem: problem('SWAP_FAILED') };
    return { ...result, status: 'unknown', problem: problem('STATUS_UNKNOWN') };
  }

  /** Runs once per order. */
  function afterBuy(wallet: string, o: StoredOrder) {
    if (o.reported) return;
    o.reported = true;
    void Promise.resolve()
      .then(() => onBuy?.(wallet))
      .catch((err: unknown) => logger.error('after-buy step failed', { name: errorFields(err).name }));
  }

  /** Waits for the one send, and asks the chain when Jupiter's answer does not settle it. */
  async function outcome(wallet: string, o: StoredOrder, sent: NonNullable<StoredOrder['sent']>): Promise<ExecuteResult> {
    const result = await sent.result;
    const signature = result.signature ?? sent.signature;
    const answer = (status: ExecuteResult['status'], why: Problem | null, outAmount: string | null = null, reason: string | null = null) => {
      // The outcome is in the line itself too, so it shows where only the line is kept, like a log export.
      const code = result.kind === 'refused' && result.code !== null ? `jupiter code ${result.code}` : null;
      const line = ['swap result', status, why?.code, code, reason && `(${reason})`].filter(Boolean).join(' ');
      logger[status === 'success' ? 'info' : 'warn'](line, {
        wallet: shortAddress(wallet),
        status,
        problem: why?.code ?? null,
        code: result.kind === 'refused' ? result.code : null,
        reason,
      });
      return { status, signature, outAmount, problem: why };
    };
    const bought = (outAmount: string | null) => {
      afterBuy(wallet, o);
      return answer('success', null, outAmount);
    };

    if (result.kind === 'success') {
      return bought(result.outAmount === null ? null : fromBaseUnits(result.outAmount, o.outDecimals));
    }
    if (result.kind === 'refused') {
      const { code, busy } = result;
      if (busy) return answer('failed', problem('BUSY'));
      if (code === -1 || code === -1005 || code === -2003) return answer('failed', problem('ORDER_EXPIRED'));
      return answer('failed', problem(code === -2004 ? 'PRICE_MOVED' : 'NOT_ACCEPTED'));
    }
    const state = signature ? await chain.getLanding(signature, o.blockhash).catch(() => 'pending') : 'pending';
    if (state === 'success') return bought(null);
    if (state === 'failed') {
      // It landed and a program stopped it. Which one, and why, decides the next fix, so it goes in the log.
      const reason = signature ? await chain.getFailure(signature).catch(() => null) : null;
      return answer('failed', problem('SWAP_FAILED'), null, reason ?? 'reason not readable');
    }
    if (state === 'expired') return answer('failed', problem('ORDER_EXPIRED'));
    return answer('unknown', problem('STATUS_UNKNOWN'));
  }

  /**
   * A wallet that adds its own safety checks, like Phantom, sends back a changed copy of the buy. Jupiter
   * only takes the transaction it built, so a copy that is still exactly our buy goes to the network from
   * here. Nothing else is ever sent this way: see checkWalletCopy.
   */
  async function walletCopy(wallet: string, o: StoredOrder, signed: Transaction) {
    const own = await signatureOf(wallet, signed);
    if (!own) throw new ApiError(400, 'BAD_SIGNATURE', "This buy isn't signed by your wallet, so we didn't send it.");
    const tables = [...new Set([...lookupTablesOf(o.transaction), ...lookupTablesOf(signed)])];
    const known = await chain.getLookupTables(tables).catch(() => {
      throw unavailable();
    });
    const check = checkWalletCopy(wallet, o.transaction, signed, known);
    const steps = check.added.join(',');
    const line = `swap wallet copy ${check.ok ? 'ok' : `refused: ${check.why}`}${steps ? `, added ${steps}` : ''}`;
    logger[check.ok ? 'info' : 'warn'](line, {
      wallet: shortAddress(wallet),
      ok: check.ok,
      why: check.ok ? null : check.why,
      added: check.added.join(',') || null,
      priorityLamports: check.ok ? Number(check.priorityLamports) : null,
    });
    if (!check.ok) throw changed();
    return {
      by: 'us' as const,
      wire: getBase64EncodedWireTransaction(signed) as string,
      signature: getBase58Decoder().decode(own),
      // The copy's own blockhash, which a wallet may have replaced with a newer one.
      blockhash: check.blockhash,
    };
  }

  /**
   * Sends a changed copy and sends it again every few seconds until it lands or can no longer land. Only the
   * first send is checked by the network, so a buy that would fail is never sent.
   */
  async function broadcast(wire: string, signature: string, blockhash: string): Promise<SendResult> {
    const first = await chain.sendTransaction(wire, { check: true });
    logger[first === 'sent' ? 'info' : 'warn'](`swap copy sent to solana: ${first}`);
    if (first === 'refused') return { kind: 'refused', code: null, signature: null };
    const started = performance.now();
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, watchEveryMs));
      const state = await chain.getLanding(signature, blockhash).catch(() => 'pending' as const);
      if (state === 'success') return { kind: 'success', signature, outAmount: null };
      // A failed or expired buy is told by outcome, which asks the chain once more.
      if (state !== 'pending' || performance.now() - started > WATCH_AT_MOST_MS) return { kind: 'uncertain', signature };
      await chain.sendTransaction(wire, { check: false });
    }
  }

  async function execute(
    wallet: string,
    { requestId, signedTransaction }: { requestId: string; signedTransaction: string },
  ): Promise<ExecuteResult> {
    const signed = decodeSigned(signedTransaction);
    const o = orders.get(keyOf(wallet, requestId));
    if (!o) return forgotten(wallet, signed);

    // Checked again on every ask, like the first time.
    const same = sameBytes(signed.messageBytes, o.transaction.messageBytes);
    const ready = same ? await sealed(wallet, o.transaction, signed) : await walletCopy(wallet, o, signed);

    // The app may lose the connection and ask again: it then waits for the first send or gets its result.
    // No await between the check and the mark, so an order is sent at most once.
    if (!o.sent) {
      if (now() / 1000 >= o.expiresAt) throw new ApiError(409, 'ORDER_EXPIRED', 'This quote expired. Nothing was bought. Please get a new one.');
      if (ready.by === 'us') {
        o.blockhash = ready.blockhash;
        o.sent = { result: broadcast(ready.wire, ready.signature, ready.blockhash), signature: ready.signature };
      } else {
        o.sent = { result: jupiter.execute({ requestId, signedTransaction: ready.wire }), signature: ready.signature };
      }
    }
    const { sent } = o;
    return within(outcome(wallet, o, sent), answerWithinMs, (): ExecuteResult => {
      logger.warn('swap result unknown SLOW', { wallet: shortAddress(wallet), status: 'unknown', problem: 'SLOW' });
      return { status: 'unknown', signature: sent.signature, outAmount: null, problem: problem('STATUS_UNKNOWN') };
    });
  }

  return { order, execute };
}
