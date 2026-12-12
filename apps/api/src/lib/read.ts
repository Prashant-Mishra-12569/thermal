import type { MiddlewareHandler } from 'hono';
import { clientIp, rateLimit } from './ratelimit.js';
import { optionalAuth, type OptionalAuthEnv } from './session.js';

export type ReadAccess = readonly [MiddlewareHandler<OptionalAuthEnv>, MiddlewareHandler<OptionalAuthEnv>];

/** Public reads: sign-in is optional and raises the limit. Share one instance, so all reads count together. */
export function readAccess(jwtSecret: string, now: () => number): ReadAccess {
  const anonymous = rateLimit({ name: 'read-ip', key: clientIp, limit: 60, windowMs: 60_000, now });
  const signedIn = rateLimit({ name: 'read', key: (c) => c.get('wallet'), limit: 120, windowMs: 60_000, now });
  return [optionalAuth(jwtSecret), (c, next) => (c.get('wallet') ? signedIn : anonymous)(c, next)];
}
