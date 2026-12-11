import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { routePath } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import type { Db } from './db/types.js';
import { ApiError, codeForStatus, errorBody } from './lib/errors.js';
import { consoleLogger, errorFields, type Logger } from './lib/logger.js';
import { healthRoutes } from './routes/health.js';
import { VERSION } from './version.js';

export interface AppDeps {
  db?: Db;
  logger?: Logger;
  version?: string;
}

export function createApp(deps: AppDeps = {}): Hono {
  const log = deps.logger ?? consoleLogger;
  const app = new Hono();

  // Request log: method, route, status, ms. Logs the route pattern when matched so
  // wallet addresses in path params never reach the logs; query strings are never logged.
  app.use('*', async (c, next) => {
    const start = performance.now();
    await next();
    const pattern = routePath(c, -1);
    log.info('request', {
      method: c.req.method,
      path: pattern && pattern !== '*' && pattern !== '/*' ? pattern : '(unmatched)',
      status: c.res.status,
      ms: Math.round(performance.now() - start),
    });
  });

  app.use('*', secureHeaders());

  app.route('/v1', healthRoutes({ version: deps.version ?? VERSION, db: deps.db }));

  app.notFound((c) => c.json(errorBody('NOT_FOUND', 'Route not found'), 404));

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(errorBody(err.code, err.message), err.status, err.headers);
    }
    if (err instanceof z.ZodError) {
      const message = err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
      return c.json(errorBody('VALIDATION_ERROR', message || 'Invalid input'), 400);
    }
    if (err instanceof HTTPException) {
      const status = err.status;
      const message = status >= 500 ? 'Internal error' : err.message || 'Request failed';
      return c.json(errorBody(codeForStatus(status), message), status);
    }
    log.error('unhandled error', { method: c.req.method, ...errorFields(err) });
    return c.json(errorBody('INTERNAL', 'Internal error'), 500);
  });

  return app;
}
