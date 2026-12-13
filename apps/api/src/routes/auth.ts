import { Hono } from 'hono';
import { z } from 'zod';
import { consumeNonce, insertNonce } from '../db/nonces.js';
import type { Db } from '../db/types.js';
import { isUniqueViolation, upsertUser } from '../db/users.js';
import { shortAddress, solanaAddress } from '../lib/address.js';
import { parseBody } from '../lib/body.js';
import { ApiError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import { clientIp, rateLimit } from '../lib/ratelimit.js';
import { signSession } from '../lib/session.js';
import type { CoinGeckoService } from '../services/coingecko.js';
import { buildSignInInput, CHAIN_ID, createNonce, NONCE_TTL_SEC, verifySignedInput } from '../services/siws.js';
import type { SolanaService } from '../services/solana.js';
import { tierFromTrades, type Tier } from '../services/tier.js';

export interface AuthDeps {
  db: Db;
  coingecko: Pick<CoinGeckoService, 'getWalletTrades'>;
  solana: SolanaService;
  jwtSecret: string;
  appDomain: string;
  logger: Logger;
  /** Epoch ms. */
  now: () => number;
  /** Runs after a sign-in, in the background. */
  onSignIn: (wallet: string) => Promise<void> | void;
}

/** Without an address, one wallet approval covers connecting and signing in. */
const nonceBody = z.object({ address: solanaAddress.optional() });

const base64 = z.base64().min(1).max(8192);

const verifyBody = z.object({
  // Only these fields are read; the signed text is rebuilt from what the server stored.
  input: z.object({
    domain: z.string().max(255),
    chainId: z.string().max(64),
    nonce: z.string().min(1).max(128),
  }),
  output: z
    .object({
      account: z.object({ address: solanaAddress, publicKey: base64.optional() }),
      signedMessage: base64.optional(),
      signature: base64,
      fallback: z.boolean().optional(),
    })
    .refine((o) => o.fallback || o.signedMessage, { path: ['signedMessage'], message: 'required' }),
});

export function authRoutes(deps: AuthDeps): Hono {
  const { db, solana, logger, now, appDomain } = deps;
  const nowSec = () => Math.floor(now() / 1000);
  const app = new Hono();

  app.post(
    '/auth/nonce',
    rateLimit({ name: 'nonce', key: clientIp, limit: 10, windowMs: 60_000, now }),
    // However many addresses someone has: far more than real people need, far less than it takes to fill the table.
    rateLimit({ name: 'nonce-all', key: () => 'everyone', limit: 600, windowMs: 60_000, now }),
    async (c) => {
      const { address } = await parseBody(c, nonceBody);
      const issuedAt = nowSec();
      const row = { nonce: createNonce(), address: address ?? null, issuedAt, expiresAt: issuedAt + NONCE_TTL_SEC };
      await insertNonce(db, row);
      c.header('Cache-Control', 'no-store');
      return c.json({ input: buildSignInInput(appDomain, row) });
    },
  );

  // Every attempt costs several calls to other services.
  app.post('/auth/verify', rateLimit({ name: 'verify', key: clientIp, limit: 20, windowMs: 60_000, now }), async (c) => {
    const { input, output } = await parseBody(c, verifyBody);

    const issued = await consumeNonce(db, input.nonce, output.account.address, nowSec());
    if (!issued) throw new ApiError(401, 'NONCE_INVALID', 'This sign-in request expired. Please try again.');
    if (input.domain !== appDomain) throw new ApiError(401, 'DOMAIN_MISMATCH', 'Sign-in was made for another site.');
    if (input.chainId !== CHAIN_ID) throw new ApiError(401, 'CHAIN_MISMATCH', 'Sign-in must be for Solana mainnet.');
    if (!verifySignedInput(buildSignInInput(appDomain, issued), output)) {
      throw new ApiError(401, 'BAD_SIGNATURE', 'We could not verify that signature. Please try again.');
    }

    const wallet = issued.address;
    const [sgtMint, skr] = await Promise.all([findSgt(wallet), solana.holdsSkr(wallet).catch(() => false)]);
    const tier = await saveUser(wallet, sgtMint, skr);

    void Promise.resolve()
      .then(() => deps.onSignIn(wallet))
      .catch((err: unknown) => logger.error('sign-in follow-up failed', { wallet: shortAddress(wallet), name: errorName(err) }));

    c.header('Cache-Control', 'no-store');
    return c.json({ token: await signSession(deps.jwtSecret, wallet, tier, nowSec()), tier, flairs: { skr } });
  });

  /** Mint, null when the wallet has none, undefined when the check itself failed. */
  async function findSgt(wallet: string): Promise<string | null | undefined> {
    try {
      return await solana.checkSeekerGenesisToken(wallet);
    } catch (err) {
      // Name only: RPC error messages may include the keyed URL.
      logger.warn('sgt check failed', { wallet: shortAddress(wallet), name: errorName(err) });
      return undefined;
    }
  }

  async function saveUser(wallet: string, sgtMint: string | null | undefined, skr: boolean): Promise<Tier> {
    if (sgtMint) {
      try {
        await upsertUser(db, { wallet, tier: 'seeker', sgtMint, skr, nowSec: nowSec() });
        return 'seeker';
      } catch (err) {
        // The unique constraint decides who owns a mint, so two wallets racing for it cannot both win.
        if (!isUniqueViolation(err)) throw err;
        logger.warn('sgt already bound to another wallet', { wallet: shortAddress(wallet) });
      }
    }
    const tier = await tierFromTrades(deps, wallet, now());
    await upsertUser(db, { wallet, tier, sgtMint: sgtMint === undefined ? undefined : null, skr, nowSec: nowSec() });
    return tier;
  }

  return app;
}

const errorName = (err: unknown) => (err instanceof Error ? err.name : 'unknown');
