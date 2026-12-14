import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { routePath } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { DEFAULT_APP_DOMAIN } from './config.js';
import { getMapAccess } from './db/map.js';
import { shortAddress } from './lib/address.js';
import { ApiError, codeForStatus, errorBody } from './lib/errors.js';
import { consoleLogger, errorFields, type Logger } from './lib/logger.js';
import { readAccess } from './lib/read.js';
import { authRoutes, type AuthDeps } from './routes/auth.js';
import { crowdRoutes } from './routes/crowd.js';
import { heatRoutes } from './routes/heat.js';
import { mapRoutes } from './routes/map.js';
import { healthRoutes } from './routes/health.js';
import { meRoutes } from './routes/me.js';
import { presenceRoutes } from './routes/presence.js';
import { roomRoutes } from './routes/rooms.js';
import { swapRoutes } from './routes/swap.js';
import { tokenRoutes } from './routes/token.js';
import { createAsk } from './services/ask.js';
import type { ChainService } from './services/chain.js';
import type { CoinGeckoService } from './services/coingecko.js';
import { createCoins, type CoinsService } from './services/coins.js';
import { createHeat, PRESENCE_TTL } from './services/heat.js';
import type { JupiterService } from './services/jupiter.js';
import type { MarketService } from './services/market.js';
import { createPayPrices } from './services/pay.js';
import { createRooms } from './services/rooms.js';
import { createSwap } from './services/swap.js';
import { createTokens } from './services/token.js';
import { VERSION } from './version.js';

/** Everything but health needs db, coingecko, solana, market and jwtSecret; without them those routes answer 503. */
export interface AppDeps extends Partial<AuthDeps> {
  version?: string;
  market?: MarketService;
  /** Token details, balances and buying. */
  trade?: {
    coingecko: Pick<CoinGeckoService, 'cg'>;
    chain: ChainService;
    jupiter: JupiterService;
    /** How long POST /v1/swap/execute waits before it answers "unknown". */
    answerWithinMs?: number;
    watchEveryMs?: number;
  };
  /** For the few pages outside CoinGecko that a question can lead to. */
  fetch?: typeof fetch;
  /** Runs after a stored check-in and after joining a room, in the background. */
  onCheckIn?: (wallet: string) => Promise<void> | void;
  /** Runs after a successful buy, in the background. */
  onBuy?: (wallet: string) => Promise<void> | void;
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

  // Our website shows live numbers. Public reads only, and without credentials.
  const site = `https://${deps.appDomain ?? DEFAULT_APP_DOMAIN}`;
  for (const path of ['/v1/heat', '/v1/trending', '/v1/token/*', '/v1/crowd']) app.use(path, cors({ origin: site, allowMethods: ['GET'] }));
  app.use('/v1/ask', cors({ origin: site, allowMethods: ['POST'], allowHeaders: ['content-type'] }));

  app.use('*', secureHeaders({ crossOriginResourcePolicy: false }));

  app.route('/v1', healthRoutes({ version: deps.version ?? VERSION, db: deps.db }));

  const { db, coingecko, solana, jwtSecret } = deps;
  if (db && coingecko && solana && jwtSecret) {
    const now = deps.now ?? Date.now;
    const appDomain = deps.appDomain ?? DEFAULT_APP_DOMAIN;
    const onSignIn = deps.onSignIn ?? (() => {});
    app.route('/v1', authRoutes({ db, coingecko, solana, jwtSecret, appDomain, logger: log, now, onSignIn }));
    /** Their trades are read, so they can count. */
    const onCheckIn = (wallet: string) =>
      void Promise.resolve()
        .then(() => deps.onCheckIn?.(wallet))
        .catch((err: unknown) =>
          log.error('check-in follow-up failed', {
            wallet: shortAddress(wallet),
            name: err instanceof Error ? err.name : 'unknown',
          }),
        );
    app.route('/v1', presenceRoutes({ db, jwtSecret, now, onCheckIn }));
    const rooms = createRooms({ db, appDomain, now, onJoin: onCheckIn });
    app.route('/v1', roomRoutes({ rooms, jwtSecret, now }));
    app.route('/v1', meRoutes({ db, rooms, jwtSecret, now }));
    app.route('/v1', mapRoutes({ db, jwtSecret, now }));
    const access = (wallet: string | undefined) => {
      const t = Math.floor(now() / 1000);
      return getMapAccess(db, wallet, t, t - PRESENCE_TTL);
    };
    const { market, trade } = deps;
    let coins: CoinsService | null = null;
    // A buy changes what the wallet owns, so My coins reads it afresh.
    const onBuy = (wallet: string) => {
      coins?.bought(wallet);
      return deps.onBuy?.(wallet);
    };
    if (market) {
      const read = readAccess(jwtSecret, now);
      const heat = createHeat({ db, market, now });
      app.route('/v1', heatRoutes({ heat, market, rooms, read, access, now }));
      // Both need more of CoinGecko than wallet trades.
      if (trade) {
        const ask = createAsk({ db, coingecko: trade.coingecko, market, heat, logger: log, now, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
        coins = createCoins({ db, coingecko: trade.coingecko, market, heat, chain: trade.chain, now });
        app.route('/v1', crowdRoutes({ ask, coins, heat, read, jwtSecret, now }));
      }
      if (trade) app.route('/v1', tokenRoutes({ tokens: createTokens({ ...trade, market, heat, now }), read, access }));
    }
    if (trade) {
      const prices = createPayPrices({ coingecko: trade.coingecko, now });
      const swap = createSwap({ ...trade, prices, logger: log, now, onBuy });
      app.route('/v1', swapRoutes({ swap, chain: trade.chain, prices, jwtSecret, now }));
    }
  }

  // Reached only when the routes above were not set up.
  const unavailable = () => {
    throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Not available: the server is not fully set up.');
  };
  const ready = db && coingecko && solana && jwtSecret;
  if (!ready) for (const path of ['/v1/auth/*', '/v1/me', '/v1/presence', '/v1/rooms', '/v1/rooms/*']) app.all(path, unavailable);
  if (!ready || !deps.market) for (const path of ['/v1/heat', '/v1/heat/top', '/v1/trending']) app.all(path, unavailable);
  if (!ready || !deps.market || !deps.trade) for (const path of ['/v1/token/:mint', '/v1/ask', '/v1/crowd', '/v1/me/coins']) app.all(path, unavailable);
  if (!ready || !deps.trade) for (const path of ['/v1/wallet/balances', '/v1/swap/*']) app.all(path, unavailable);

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
