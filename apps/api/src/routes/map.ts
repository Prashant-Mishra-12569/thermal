import { Hono } from 'hono';
import { getMapAccess, openMap, type MapAccess } from '../db/map.js';
import type { Db } from '../db/types.js';
import { rateLimit } from '../lib/ratelimit.js';
import { requireAuth, type AuthEnv } from '../lib/session.js';
import { PRESENCE_TTL } from '../services/heat.js';

export interface MapDeps {
  db: Db;
  jwtSecret: string;
  /** Epoch ms. */
  now: () => number;
}

const toJson = (a: MapAccess) => (a.open ? { open: true, until: a.until } : { open: false, reason: a.reason, until: a.until });

/**
 * Share to see. Opening the map counts the user in their area for the next 24 hours, even if they turn sharing
 * off meanwhile. The app says so before the first opening.
 */
export function mapRoutes({ db, jwtSecret, now }: MapDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>();
  const nowSec = () => Math.floor(now() / 1000);
  app.use(
    '/map/*',
    requireAuth(jwtSecret),
    rateLimit({ name: 'map', key: (c) => c.get('wallet'), limit: 30, windowMs: 60_000, now }),
    async (c, next) => {
      await next();
      c.header('Cache-Control', 'no-store');
    },
  );
  app.get('/map/access', async (c) => c.json(toJson(await getMapAccess(db, c.var.wallet, nowSec(), nowSec() - PRESENCE_TTL))));
  app.post('/map/open', async (c) => c.json(toJson(await openMap(db, c.var.wallet, nowSec(), nowSec() - PRESENCE_TTL))));
  return app;
}
