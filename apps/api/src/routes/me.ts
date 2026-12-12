import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../db/types.js';
import { deleteUser, getUser, updateUser, type UserRow } from '../db/users.js';
import { parseBody } from '../lib/body.js';
import { ApiError } from '../lib/errors.js';
import { optOutId } from '../lib/optout.js';
import { rateLimit } from '../lib/ratelimit.js';
import { requireAuth, type AuthEnv } from '../lib/session.js';
import type { RoomService } from '../services/rooms.js';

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

async function toMe(user: UserRow | undefined, rooms: Pick<RoomService, 'current'>) {
  // Valid token, but the account was deleted.
  if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
  const room = await rooms.current(user.wallet);
  return {
    wallet: user.wallet,
    tier: user.tier,
    flairs: { skr: user.skr_holder },
    ghost: user.ghost,
    areaRes: user.area_res,
    /** At most one: joining a room leaves the last one. */
    rooms: room ? [room] : [],
  };
}

export interface MeDeps {
  db: Db;
  rooms: Pick<RoomService, 'current'>;
  jwtSecret: string;
  now: () => number;
}

export function meRoutes(opts: MeDeps): Hono<AuthEnv> {
  const { db, rooms } = opts;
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

  app.get('/me', async (c) => c.json(await toMe(await getUser(db, c.var.wallet), rooms)));

  app.patch('/me', async (c) => {
    const patch = await parseBody(c, patchBody);
    return c.json({ me: await toMe(await updateUser(db, c.var.wallet, patch), rooms) });
  });

  app.delete('/me', async (c) => {
    await deleteUser(db, c.var.wallet, optOutId(opts.jwtSecret, c.var.wallet));
    return c.json({ ok: true });
  });

  return app;
}
