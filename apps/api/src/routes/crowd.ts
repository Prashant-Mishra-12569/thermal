import { Hono } from 'hono';
import { z } from 'zod';
import { parseBody } from '../lib/body.js';
import { clientIp, rateLimit } from '../lib/ratelimit.js';
import type { ReadAccess } from '../lib/read.js';
import { requireAuth, type AuthEnv, type OptionalAuthEnv } from '../lib/session.js';
import type { AskService } from '../services/ask.js';
import type { CoinsService } from '../services/coins.js';
import type { HeatService } from '../services/heat.js';

const askBody = z.strictObject({ text: z.string().min(1).max(2000) });

export interface CrowdRouteDeps {
  ask: AskService;
  coins: CoinsService;
  heat: Pick<HeatService, 'moves'>;
  read: ReadAccess;
  jwtSecret: string;
  now: () => number;
}

export function crowdRoutes({ ask, coins, heat, read, jwtSecret, now }: CrowdRouteDeps): Hono<OptionalAuthEnv> {
  const app = new Hono<OptionalAuthEnv>();

  /** Where real people are going, and what they are leaving. */
  app.get('/crowd', ...read, async (c) => c.json(await heat.moves()));

  // One question can lead to several lookups, so it has a limit of its own. The text is never logged or stored.
  app.post('/ask', rateLimit({ name: 'ask', key: clientIp, limit: 20, windowMs: 60_000, now }), async (c) => {
    const { text } = await parseBody(c, askBody);
    c.header('Cache-Control', 'no-store');
    return c.json(await ask.ask(text));
  });

  const own = new Hono<AuthEnv>();
  own.get(
    '/me/coins',
    requireAuth(jwtSecret),
    rateLimit({ name: 'coins', key: (c) => c.get('wallet'), limit: 20, windowMs: 60_000, now }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      return c.json({ coins: await coins.list(c.var.wallet) });
    },
  );
  app.route('/', own as unknown as Hono<OptionalAuthEnv>);
  return app;
}
