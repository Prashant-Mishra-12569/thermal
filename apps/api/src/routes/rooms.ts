import { Hono } from 'hono';
import { z } from 'zod';
import { parseBody } from '../lib/body.js';
import { ApiError } from '../lib/errors.js';
import { rateLimit } from '../lib/ratelimit.js';
import { requireAuth, type AuthEnv } from '../lib/session.js';
import { cleanRoomCode, ROOM_CODE, type RoomService } from '../services/rooms.js';

const MAX_HOURS = 72;

const createBody = z.strictObject({
  // Other people read this name, so plain text only: no line breaks, no links.
  name: z
    .string()
    .max(200)
    .transform((s) => s.normalize('NFC').replace(/\s+/g, ' ').trim())
    .pipe(
      z
        .string()
        .min(2, 'use at least 2 characters')
        .max(40, 'use at most 40 characters')
        .regex(/^[\p{L}\p{M}\p{N} '’&+#!?(),-]+$/u, 'use letters, numbers and simple punctuation'),
    ),
  hours: z.number().int().min(1).max(MAX_HOURS),
});

const codeParam = z.string().max(32).transform(cleanRoomCode).pipe(z.string().regex(ROOM_CODE));
const idParam = z.uuid();

export function roomRoutes(opts: { rooms: RoomService; jwtSecret: string; now: () => number }): Hono<AuthEnv> {
  const { rooms, jwtSecret, now } = opts;
  const app = new Hono<AuthEnv>();
  const auth = requireAuth(jwtSecret);
  const creates = rateLimit({ name: 'rooms-create', key: (c) => c.get('wallet'), limit: 5, windowMs: 60 * 60_000, now });
  // Low, so codes cannot be found by trying.
  const lookups = rateLimit({ name: 'rooms', key: (c) => c.get('wallet'), limit: 30, windowMs: 60_000, now });

  const readCode = (value: string): string => {
    const code = codeParam.safeParse(value);
    if (!code.success) throw new ApiError(404, 'ROOM_NOT_FOUND', 'No room has this code.');
    return code.data;
  };

  app.post('/rooms', auth, creates, async (c) => {
    const { name, hours } = await parseBody(c, createBody);
    return c.json({ room: await rooms.create(c.var.wallet, name, hours) }, 201);
  });

  app.get('/rooms/:code', auth, lookups, async (c) =>
    c.json({ room: await rooms.find(c.var.wallet, readCode(c.req.param('code'))) }),
  );

  app.post('/rooms/:code/join', auth, lookups, async (c) =>
    c.json({ room: await rooms.join(c.var.wallet, readCode(c.req.param('code'))) }),
  );

  app.post('/rooms/:id/leave', auth, lookups, async (c) => {
    await rooms.leave(c.var.wallet, idParam.parse(c.req.param('id')));
    return c.json({ ok: true });
  });

  return app;
}
