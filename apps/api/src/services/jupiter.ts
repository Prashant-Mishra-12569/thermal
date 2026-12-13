import { z } from 'zod';
import type { Logger } from '../lib/logger.js';

// Swap API v2: https://developers.jup.ag/docs/swap/order-and-execute
export const JUPITER_BASE = 'https://api.jup.ag/swap/v2';
const ORDER_TIMEOUT_MS = 10_000;
/** Execute waits until the transaction lands or expires, which takes up to about a minute. */
const EXECUTE_TIMEOUT_MS = 90_000;

const baseUnits = z.string().regex(/^\d+$/);
const unixOrHeight = z.union([z.string(), z.number()]).nullish().catch(null);
const num = z.number().finite().nullish().catch(null);
const who = z.string().nullish().catch(null);

const orderSchema = z.object({
  requestId: z.string().min(1).max(200),
  inputMint: z.string(),
  outputMint: z.string(),
  inAmount: baseUnits,
  outAmount: baseUnits,
  /** Null or empty when it could not be built. */
  transaction: z.string().nullish(),
  taker: z.string().nullish(),
  router: z.string(),
  errorCode: num,
  inUsdValue: num,
  outUsdValue: num,
  /** Percentage points; negative is worse than the market. */
  priceImpact: num,
  feeBps: num,
  signatureFeeLamports: num,
  signatureFeePayer: who,
  prioritizationFeeLamports: num,
  prioritizationFeePayer: who,
  rentFeeLamports: num,
  rentFeePayer: who,
  lastValidBlockHeight: unixOrHeight,
  /** Unix seconds. Market maker quotes only. */
  expireAt: unixOrHeight,
});
export type JupiterOrder = z.infer<typeof orderSchema>;

const executeSchema = z.object({
  status: z.string().nullish().catch(null),
  signature: z
    .string()
    .regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/)
    .nullish()
    .catch(null),
  code: num,
  totalOutputAmount: baseUnits.nullish().catch(null),
});

export class JupiterError extends Error {
  constructor(readonly code: 'RATE_LIMITED' | 'REFUSED' | 'UNAVAILABLE') {
    super(`Jupiter order failed: ${code}`);
    this.name = 'JupiterError';
  }
}

export type SendResult =
  | { kind: 'success'; signature: string; outAmount: bigint | null }
  /** It was not accepted and cannot go through. */
  | { kind: 'refused'; code: number | null; signature: string | null; busy?: boolean }
  /** It may have gone through or still can. `signature` tells, when known. */
  | { kind: 'uncertain'; signature: string | null };

/**
 * Codes for an order that was turned down, so it cannot land. The others ("failed to land", "unknown
 * error", new codes) prove nothing: those are checked on chain.
 */
const REFUSED_CODES = new Set([-1, -2, -3, -1002, -1003, -1004, -1005, -2002, -2003, -2004]);

export interface JupiterService {
  /** Without a taker it is only a price. */
  order(request: {
    inputMint: string;
    outputMint: string;
    amount: bigint;
    taker?: string;
    /** Routes to leave out, such as `jupiterz` (market makers, who sign after the taker). */
    excludeRouters?: string[];
  }): Promise<JupiterOrder>;
  /** Sends once and never retries. Never throws. */
  execute(request: { requestId: string; signedTransaction: string }): Promise<SendResult>;
}

export interface JupiterOptions {
  apiKey: string | undefined;
  logger: Logger;
  baseUrl?: string;
  fetch?: typeof fetch;
  executeTimeoutMs?: number;
}

export function createJupiter(options: JupiterOptions): JupiterService {
  const { apiKey, logger, baseUrl = JUPITER_BASE, executeTimeoutMs = EXECUTE_TIMEOUT_MS } = options;
  const doFetch = options.fetch ?? fetch;

  /** Null when there was no usable answer. Upstream messages are never logged or passed on. */
  async function call(endpoint: 'order' | 'execute', path: string, init: RequestInit, timeoutMs: number) {
    const started = performance.now();
    const log = (status: number | string) =>
      logger[status === 200 ? 'info' : 'warn']('jupiter', { endpoint, status, ms: Math.round(performance.now() - started) });
    try {
      const res = await doFetch(`${baseUrl}${path}`, {
        ...init,
        headers: {
          accept: 'application/json',
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          ...(apiKey ? { 'x-api-key': apiKey } : {}),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      log(res.status);
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
      return { status: res.status, body };
    } catch (err) {
      log(err instanceof Error && err.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR');
      return null;
    }
  }

  return {
    async order({ inputMint, outputMint, amount, taker, excludeRouters }) {
      const query = new URLSearchParams({
        inputMint,
        outputMint,
        amount: amount.toString(),
        ...(taker ? { taker } : {}),
        ...(excludeRouters?.length ? { excludeRouters: excludeRouters.join(',') } : {}),
      });
      const res = await call('order', `/order?${query}`, { method: 'GET' }, ORDER_TIMEOUT_MS);
      if (res?.status === 429) throw new JupiterError('RATE_LIMITED');
      if (res?.status === 400) throw new JupiterError('REFUSED');
      if (res?.status !== 200) throw new JupiterError('UNAVAILABLE');
      const parsed = orderSchema.safeParse(res.body);
      if (!parsed.success) {
        logger.warn('jupiter response shape changed', { fields: parsed.error.issues.map((i) => i.path.join('.')).slice(0, 5) });
        throw new JupiterError('UNAVAILABLE');
      }
      return parsed.data;
    },

    async execute(request) {
      const init = { method: 'POST', body: JSON.stringify(request) };
      const res = await call('execute', '/execute', init, executeTimeoutMs);
      const body = executeSchema.safeParse(res?.body).data;
      const signature = body?.signature ?? null;
      if (!res || res.status >= 500 || res.status === 408) return { kind: 'uncertain', signature };
      if (res.status === 429) return { kind: 'refused', code: null, signature: null, busy: true };
      const code = body?.code ?? null;
      if (res.status === 200 && body?.status === 'Success' && signature) {
        return { kind: 'success', signature, outAmount: body.totalOutputAmount ? BigInt(body.totalOutputAmount) : null };
      }
      const refused = code === null ? res.status !== 200 : REFUSED_CODES.has(code);
      return refused ? { kind: 'refused', code, signature } : { kind: 'uncertain', signature };
    },
  };
}
