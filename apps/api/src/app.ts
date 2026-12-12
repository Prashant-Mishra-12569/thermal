import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { routePath } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { DEFAULT_APP_DOMAIN } from './config.js';
import { ApiError, codeForStatus, errorBody } from './lib/errors.js';
import { consoleLogger, errorFields, type Logger } from './lib/logger.js';
import { authRoutes, type AuthDeps } from './routes/auth.js';
import { healthRoutes } from './routes/health.js';
import { meRoutes } from './routes/me.js';
import { VERSION } from './version.js';

/** Sign-in needs db, coingecko, solana and jwtSecret; without them its routes answer 503. */
export interface AppDeps extends Partial<AuthDeps> {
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

  const { db, coingecko, solana, jwtSecret } = deps;
  if (db && coingecko && solana && jwtSecret) {
    const now = deps.now ?? Date.now;
    const appDomain = deps.appDomain ?? DEFAULT_APP_DOMAIN;
    const onSignIn = deps.onSignIn ?? (() => {});
    app.route('/v1', authRoutes({ db, coingecko, solana, jwtSecret, appDomain, logger: log, now, onSignIn }));
    app.route('/v1', meRoutes({ db, jwtSecret, now }));
  } else {
    const unavailable = () => {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Sign-in is not available: the server is not fully set up.');
    };
    app.all('/v1/auth/*', unavailable);
    app.all('/v1/me', unavailable);
  }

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
