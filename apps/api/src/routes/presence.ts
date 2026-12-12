import { Hono } from 'hono';
import { z } from 'zod';
import { checkIn } from '../db/presence.js';
import type { Db } from '../db/types.js';
import { getUser } from '../db/users.js';
import { parseBody } from '../lib/body.js';
import { checkInCell } from '../lib/cell.js';
import { ApiError } from '../lib/errors.js';
import { FixedWindowLimiter, rateLimit } from '../lib/ratelimit.js';
import { requireAuth, type AuthEnv } from '../lib/session.js';

const CHECK_IN_EVERY_MS = 2 * 60_000;

const presenceBody = z.strictObject({ cell: checkInCell });

export interface PresenceDeps {
  db: Db;
  jwtSecret: string;
  /** Epoch ms. */
  now: () => number;
  /** Starts background work after a stored check-in. Must not throw. */
  onCheckIn: (wallet: string) => void;
}

// The cell is never logged, and never put in an error message.
export function presenceRoutes({ db, jwtSecret, now, onCheckIn }: PresenceDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>();
  // In memory, not from the presence row: ghost mode deletes that row.
  const checkIns = new FixedWindowLimiter({ limit: 1, windowMs: CHECK_IN_EVERY_MS, now });

  app.post(
    '/presence',
    requireAuth(jwtSecret),
    rateLimit({ name: 'presence', key: (c) => c.get('wallet'), limit: 120, windowMs: 60_000, now }),
    async (c) => {
      const { wallet } = c.var;
      const { cell } = await parseBody(c, presenceBody);

      const slot = checkIns.hit(wallet);
      if (!slot.allowed) {
        const wait = Math.max(1, Math.ceil((slot.resetAt - now()) / 1000));
        throw new ApiError(429, 'RATE_LIMITED', 'You checked in a moment ago.', { 'Retry-After': String(wait) });
      }
      let stored = false;
      try {
        stored = await checkIn(db, wallet, cell, Math.floor(now() / 1000));
      } finally {
        if (!stored) checkIns.reset(wallet);
      }
      if (!stored) {
        if (await getUser(db, wallet)) throw new ApiError(403, 'GHOST_MODE', 'Turn off ghost mode to share your area.');
        throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
      }
      onCheckIn(wallet);
      return c.json({ ok: true });
    },
  );
  return app;
}
