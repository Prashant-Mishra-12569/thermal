import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../db/types.js';
import { deleteUser, getUser, updateUser, type UserRow } from '../db/users.js';
import { parseBody } from '../lib/body.js';
import { ApiError } from '../lib/errors.js';
import { rateLimit } from '../lib/ratelimit.js';
import { requireAuth, type AuthEnv } from '../lib/session.js';

const patchBody = z.strictObject({
  ghost: z.boolean().optional(),
  areaRes: z.union([z.literal(6), z.literal(7)]).optional(),
  /** Expo push token; null turns push off. */
  pushToken: z
    .string()
    .max(200)
    .regex(/^Expo(nent)?PushToken\[[\w-]+\]$/, 'must be an Expo push token')
    .nullable()
    .optional(),
  notifSpikes: z.boolean().optional(),
  notifRooms: z.boolean().optional(),
});

function toMe(user: UserRow | undefined) {
  // Valid token, but the account was deleted.
  if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
  return {
    wallet: user.wallet,
    tier: user.tier,
    flairs: { skr: user.skr_holder },
    ghost: user.ghost,
    areaRes: user.area_res,
    rooms: [],
  };
}

export function meRoutes(opts: { db: Db; jwtSecret: string; now: () => number }): Hono<AuthEnv> {
  const { db } = opts;
  const app = new Hono<AuthEnv>();
  app.use(
    '/me',
    requireAuth(opts.jwtSecret),
    rateLimit({ name: 'me', key: (c) => c.get('wallet'), limit: 120, windowMs: 60_000, now: opts.now }),
    async (c, next) => {
      await next();
      c.header('Cache-Control', 'no-store');
    },
  );

  app.get('/me', async (c) => c.json(toMe(await getUser(db, c.var.wallet))));

  app.patch('/me', async (c) => {
    const patch = await parseBody(c, patchBody);
    return c.json({ me: toMe(await updateUser(db, c.var.wallet, patch)) });
  });

  app.delete('/me', async (c) => {
    await deleteUser(db, c.var.wallet);
    return c.json({ ok: true });
  });

  return app;
}
