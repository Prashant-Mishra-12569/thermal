import { Hono } from 'hono';
import { z } from 'zod';
import { solanaAddress } from '../lib/address.js';
import { checkInCell } from '../lib/cell.js';
import { ApiError } from '../lib/errors.js';
import type { ReadAccess } from '../lib/read.js';
import type { OptionalAuthEnv } from '../lib/session.js';
import type { TokenService } from '../services/token.js';

const params = z.object({ mint: solanaAddress });
const query = z.object({ cell: checkInCell.optional(), window: z.enum(['1h', '24h', '7d']).default('24h') });

export function tokenRoutes({ tokens, read }: { tokens: TokenService; read: ReadAccess }): Hono<OptionalAuthEnv> {
  const app = new Hono<OptionalAuthEnv>();

  app.get('/token/:mint', ...read, async (c) => {
    const { mint } = params.parse(c.req.param());
    const { cell, window } = query.parse(c.req.query());
    const bundle = await tokens.bundle(mint, cell ? { scope: 'near', cell } : { scope: 'all' }, window);
    if (!bundle) throw new ApiError(404, 'TOKEN_NOT_FOUND', "We couldn't find this token.");
    return c.json(bundle);
  });

  return app;
}
