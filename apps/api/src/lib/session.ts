import type { MiddlewareHandler } from 'hono';
import { sign, verify } from 'hono/jwt';
import type { Tier } from '../services/tier.js';
import { isSolanaAddress } from './address.js';
import { ApiError } from './errors.js';

export const SESSION_TTL_SEC = 7 * 24 * 60 * 60;

export type AuthEnv = { Variables: { wallet: string } };
export type OptionalAuthEnv = { Variables: { wallet?: string } };

export function signSession(secret: string, wallet: string, tier: Tier, nowSec: number): Promise<string> {
  return sign({ sub: wallet, tier, iat: nowSec, exp: nowSec + SESSION_TTL_SEC }, secret, 'HS256');
}

/** Wallet from a valid Bearer token, else null. */
async function readSession(secret: string, header: string | undefined): Promise<string | null> {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(header ?? '')?.[1];
  if (!token) return null;
  try {
    const { sub, exp } = await verify(token, secret, 'HS256');
    return typeof exp === 'number' && typeof sub === 'string' && isSolanaAddress(sub) ? sub : null;
  } catch {
    return null;
  }
}

export function requireAuth(secret: string): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const wallet = await readSession(secret, c.req.header('authorization'));
    if (!wallet) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
    c.set('wallet', wallet);
    await next();
  };
}

/** For public reads: a missing, bad or expired token just means anonymous. */
export function optionalAuth(secret: string): MiddlewareHandler<OptionalAuthEnv> {
  return async (c, next) => {
    const wallet = await readSession(secret, c.req.header('authorization'));
    if (wallet) c.set('wallet', wallet);
    await next();
  };
}
