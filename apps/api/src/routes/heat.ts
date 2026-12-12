import { Hono } from 'hono';
import { z } from 'zod';
import { checkInCell } from '../lib/cell.js';
import { ApiError } from '../lib/errors.js';
import type { ReadAccess } from '../lib/read.js';
import type { OptionalAuthEnv } from '../lib/session.js';
import { zoomToResolution, type HeatService } from '../services/heat.js';
import type { MarketService } from '../services/market.js';

const heatQuery = z.object({
  scope: z.enum(['near', 'all', 'room']).default('near'),
  window: z.enum(['1h', '24h', '7d']).default('24h'),
  cell: checkInCell.optional(),
  zoom: z.coerce.number().min(0).max(24).default(11),
});

const topQuery = z.object({ cell: checkInCell });

export interface HeatRouteDeps {
  heat: HeatService;
  market: MarketService;
  read: ReadAccess;
}

export function heatRoutes({ heat, market, read }: HeatRouteDeps): Hono<OptionalAuthEnv> {
  const app = new Hono<OptionalAuthEnv>();

  app.get('/heat', ...read, async (c) => {
    const { scope, window, cell, zoom } = heatQuery.parse(c.req.query());
    if (scope === 'room') throw new ApiError(501, 'NOT_AVAILABLE', 'Rooms are not available yet.');
    const res = zoomToResolution(zoom);
    if (scope === 'all') return c.json(await heat.heat({ scope }, window, res));
    if (!cell) throw new ApiError(400, 'VALIDATION_ERROR', 'cell: required when scope is near');
    return c.json(await heat.heat({ scope, cell }, window, res));
  });

  app.get('/heat/top', ...read, async (c) => c.json(await heat.top(topQuery.parse(c.req.query()).cell)));

  app.get('/trending', ...read, async (c) => {
    const trending = await market.getTrending().catch(() => {
      throw new ApiError(502, 'UPSTREAM_ERROR', 'Market data is not available right now.');
    });
    return c.json({ scope: 'global', title: 'Trending on Solana', source: 'CoinGecko', ...trending });
  });

  return app;
}
