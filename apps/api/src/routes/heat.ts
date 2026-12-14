import { Hono } from 'hono';
import { z } from 'zod';
import type { MapAccess } from '../db/map.js';
import { checkInCell } from '../lib/cell.js';
import { ApiError } from '../lib/errors.js';
import type { ReadAccess } from '../lib/read.js';
import type { OptionalAuthEnv } from '../lib/session.js';
import { zoomToResolution, type HeatResult, type HeatService } from '../services/heat.js';
import type { MarketService } from '../services/market.js';
import type { RoomService } from '../services/rooms.js';

const heatQuery = z.object({
  scope: z.enum(['near', 'all', 'room']).default('near'),
  window: z.enum(['1h', '24h', '7d']).default('24h'),
  cell: checkInCell.optional(),
  room: z.uuid().optional(),
  zoom: z.coerce.number().min(0).max(24).default(11),
});

const topQuery = z.object({ cell: checkInCell });

export interface HeatRouteDeps {
  heat: HeatService;
  market: MarketService;
  rooms: Pick<RoomService, 'requireMember'>;
  read: ReadAccess;
  /** Whether this wallet may see the map. */
  access: (wallet: string | undefined) => Promise<MapAccess>;
  /** Epoch ms. */
  now: () => number;
}

/** Without access: no hexagons anywhere, and nothing about one place. What everyone buys stays. */
function lock(result: HeatResult, access: Exclude<MapAccess, { open: true }>, near: boolean): HeatResult {
  const locked = { reason: access.reason, until: access.until };
  return near ? { ...result, cells: [], hot: [], people: null, locked } : { ...result, cells: [], locked };
}

export function heatRoutes({ heat, market, rooms, read, access, now }: HeatRouteDeps): Hono<OptionalAuthEnv> {
  const app = new Hono<OptionalAuthEnv>();

  app.get('/heat', ...read, async (c) => {
    const { scope, window, cell, room, zoom } = heatQuery.parse(c.req.query());
    if (scope === 'room') {
      if (!room) throw new ApiError(400, 'VALIDATION_ERROR', 'room: required when scope is room');
      const wallet = c.get('wallet');
      if (!wallet) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
      const { id } = await rooms.requireMember(wallet, room);
      c.header('Cache-Control', 'no-store');
      return c.json(await heat.room(id, window));
    }
    const res = zoomToResolution(zoom);
    if (scope === 'near' && !cell) throw new ApiError(400, 'VALIDATION_ERROR', 'cell: required when scope is near');
    const [result, allowed] = await Promise.all([
      scope === 'near' && cell ? heat.heat({ scope, cell }, window, res) : heat.heat({ scope: 'all' }, window, res),
      access(c.get('wallet')),
    ]);
    // The answer depends on who asks.
    if (c.get('wallet')) c.header('Cache-Control', 'private, no-store');
    return c.json(allowed.open ? result : lock(result, allowed, scope === 'near'));
  });

  app.get('/heat/top', ...read, async (c) => {
    const { cell } = topQuery.parse(c.req.query());
    const allowed = await access(c.get('wallet'));
    if (!allowed.open) return c.json({ hot: [], updatedAt: Math.floor(now() / 1000) });
    return c.json(await heat.top(cell));
  });

  app.get('/trending', ...read, async (c) => {
    const trending = await market.getTrending().catch(() => {
      throw new ApiError(502, 'UPSTREAM_ERROR', 'Market data is not available right now.');
    });
    return c.json({ scope: 'global', title: 'Trending on Solana', source: 'CoinGecko', ...trending });
  });

  return app;
}
