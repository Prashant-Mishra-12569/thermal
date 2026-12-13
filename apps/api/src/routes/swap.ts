import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { solanaAddress } from '../lib/address.js';
import { fromBaseUnits } from '../lib/amount.js';
import { parseBody } from '../lib/body.js';
import { rateLimit } from '../lib/ratelimit.js';
import { requireAuth, type AuthEnv } from '../lib/session.js';
import type { ChainService } from '../services/chain.js';
import { PAY_TOKENS, type PayPrices, type PayPriceService, type PayToken } from '../services/pay.js';
import type { SwapService } from '../services/swap.js';

// Strict: a body that names a taker or a raw amount is refused, not ignored.
const orderBody = z.strictObject({
  payWith: z.enum(['SOL', 'USDC', 'SKR']),
  outputMint: solanaAddress,
  usd: z.number(),
});

const executeBody = z.strictObject({
  requestId: z.string().min(1).max(200),
  signedTransaction: z
    .string()
    .min(1)
    .max(8192)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'must be base64'),
});

const sentBody = z.strictObject({
  requestId: z.string().min(1).max(200),
  signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/, 'must be a transaction signature'),
});

export interface SwapRouteDeps {
  swap: SwapService;
  chain: Pick<ChainService, 'getBalances'>;
  prices: PayPriceService;
  jwtSecret: string;
  /** Epoch ms. */
  now: () => number;
}

export function swapRoutes({ swap, chain, prices, jwtSecret, now }: SwapRouteDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>();
  const noStore: MiddlewareHandler = async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  };
  const signedIn = (name: string, limit: number) =>
    [
      requireAuth(jwtSecret),
      rateLimit({ name, key: (c) => c.get('wallet'), limit, windowMs: 60_000, now }),
      noStore,
    ] as const;

  app.get('/wallet/balances', ...signedIn('balances', 60), async (c) => {
    const [units, price] = await Promise.all([
      chain.getBalances(c.var.wallet),
      prices.get().catch((): PayPrices => ({ SOL: null, USDC: null, SKR: null })),
    ]);
    const show = (token: PayToken, amount: bigint | null) => {
      const text = amount === null ? null : fromBaseUnits(amount, PAY_TOKENS[token].decimals);
      const usd = price[token];
      return { amount: text, usd: text === null || usd === null ? null : Math.round(Number(text) * usd * 100) / 100 };
    };
    return c.json({ sol: show('SOL', units.sol), usdc: show('USDC', units.usdc), skr: show('SKR', units.skr) });
  });

  app.post('/swap/order', ...signedIn('swap-order', 20), async (c) =>
    c.json(await swap.order(c.var.wallet, await parseBody(c, orderBody))),
  );

  app.post('/swap/execute', ...signedIn('swap-execute', 20), async (c) =>
    c.json(await swap.execute(c.var.wallet, await parseBody(c, executeBody))),
  );

  // The wallet sent the buy itself. Only reads the chain.
  app.post('/swap/sent', ...signedIn('swap-sent', 30), async (c) =>
    c.json(await swap.sent(c.var.wallet, await parseBody(c, sentBody))),
  );

  return app;
}
