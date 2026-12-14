import { Hono } from 'hono';
import { z } from 'zod';
import { solanaAddress } from '../lib/address.js';
import type { MapAccess } from '../db/map.js';
import { checkInCell } from '../lib/cell.js';
import { ApiError } from '../lib/errors.js';
import type { ReadAccess } from '../lib/read.js';
import type { OptionalAuthEnv } from '../lib/session.js';
import type { TokenService } from '../services/token.js';

const params = z.object({ mint: solanaAddress });
const query = z.object({ cell: checkInCell.optional(), window: z.enum(['1h', '24h', '7d']).default('24h') });

export interface TokenRouteDeps {
  tokens: TokenService;
  read: ReadAccess;
  /** Whether this wallet may see what is bought near a place. */
  access: (wallet: string | undefined) => Promise<MapAccess>;
}

export function tokenRoutes({ tokens, read, access }: TokenRouteDeps): Hono<OptionalAuthEnv> {
  const app = new Hono<OptionalAuthEnv>();

  app.get('/token/:mint', ...read, async (c) => {
    const { mint } = params.parse(c.req.param());
    const { cell, window } = query.parse(c.req.query());
    // Only people who share their area see what is bought near a place.
    const near = cell && (await access(c.get('wallet'))).open;
    const bundle = await tokens.bundle(mint, near ? { scope: 'near', cell } : { scope: 'all' }, window);
    if (!bundle) throw new ApiError(404, 'TOKEN_NOT_FOUND', "We couldn't find this token.");
    return c.json(bundle);
  });

  return app;
}
