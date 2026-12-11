import { Hono } from 'hono';
import { ping, type Db } from '../db/types.js';

export type DbStatus = 'ok' | 'down' | 'unconfigured';

export function healthRoutes(opts: { version: string; db: Db | undefined }): Hono {
  const app = new Hono();
  app.get('/health', async (c) => {
    const db: DbStatus = opts.db ? ((await ping(opts.db)) ? 'ok' : 'down') : 'unconfigured';
    // Stays 200 while the process is up so the platform does not restart it over a DB blip.
    return c.json({ ok: true, version: opts.version, db });
  });
  return app;
}
