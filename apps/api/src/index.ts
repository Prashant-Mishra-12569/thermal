import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { describeConfig, loadConfig } from './config.js';
import { finishGhosts } from './db/map.js';
import { deleteExpiredNonces } from './db/nonces.js';
import { migrate } from './db/migrate.js';
import { createPostgresDb } from './db/postgres.js';
import type { Db } from './db/types.js';
import { loadDotEnv } from './env.js';
import { createFundingJob, FUNDING_EVERY_MS } from './jobs/funding.js';
import { createHoldings, HOLDINGS_EVERY_MS } from './jobs/holdings.js';
import { createIngestor, INGEST_EVERY_MS } from './jobs/ingest.js';
import { createPulse, PULSE_EVERY_MS } from './jobs/pulse.js';
import { deleteOldData } from './jobs/retention.js';
import { Scheduler } from './jobs/scheduler.js';
import { TtlCache } from './lib/cache.js';
import { consoleLogger as log, errorFields } from './lib/logger.js';
import { createChain } from './services/chain.js';
import { createCoinGecko } from './services/coingecko.js';
import { createFunding } from './services/funding.js';
import { createHolders } from './services/holders.js';
import { createJupiter } from './services/jupiter.js';
import { createMarket } from './services/market.js';
import { createSolana } from './services/solana.js';
import { VERSION } from './version.js';

loadDotEnv();
const config = loadConfig();
const db: Db | undefined = config.DATABASE_URL ? createPostgresDb(config.DATABASE_URL) : undefined;
const scheduler = new Scheduler(log);
const coingecko = createCoinGecko({
  baseUrl: config.CG_BASE,
  apiKey: config.COINGECKO_API_KEY,
  logger: log,
  cache: new TtlCache(),
});
const ingestor = db && config.COINGECKO_API_KEY ? createIngestor({ db, coingecko, logger: log }) : undefined;
const pulse =
  db && config.COINGECKO_API_KEY && config.HELIUS_RPC_URL && config.JWT_SECRET
    ? createPulse({
        db,
        coingecko,
        holders: createHolders({ rpcUrl: config.HELIUS_RPC_URL }),
        logger: log,
        secret: config.JWT_SECRET,
      })
    : undefined;
/** Who sent each wallet its first SOL, so one person's many wallets count once. */
const fundingJob =
  db && config.HELIUS_RPC_URL
    ? createFundingJob({ db, funding: createFunding({ rpcUrl: config.HELIUS_RPC_URL, logger: log }), logger: log })
    : undefined;
const holdings = db && config.COINGECKO_API_KEY ? createHoldings({ db, coingecko, logger: log }) : undefined;
/** CoinGecko needs a moment to list a new trade, and reads end at the last full minute. */
const READ_AFTER_BUY_MS = 2 * 60_000;

const app = createApp({
  db,
  logger: log,
  coingecko,
  market: createMarket({ coingecko }),
  solana: createSolana({ rpcUrl: config.HELIUS_RPC_URL, logger: log }),
  trade: {
    coingecko,
    chain: createChain({ rpcUrl: config.HELIUS_RPC_URL, logger: log }),
    jupiter: createJupiter({ apiKey: config.JUPITER_API_KEY, logger: log }),
  },
  jwtSecret: config.JWT_SECRET,
  appDomain: config.APP_DOMAIN,
  onSignIn: (wallet) => {
    void fundingJob?.check(wallet);
    return ingestor?.ingest(wallet);
  },
  onCheckIn: (wallet) => ingestor?.catchUp(wallet),
  onBuy: (wallet) => {
    const read = () => void ingestor?.catchUp(wallet).catch((err: unknown) => log.error('read after buy failed', errorFields(err)));
    setTimeout(read, READ_AFTER_BUY_MS).unref();
  },
});

const missing = (['DATABASE_URL', 'JWT_SECRET', 'COINGECKO_API_KEY', 'HELIUS_RPC_URL'] as const).filter((k) => !config[k]);
if (missing.length) log.warn('sign-in is off or limited: variables not set', { missing });
if (!config.JUPITER_API_KEY) log.warn('buying is limited to 30 quotes a minute: JUPITER_API_KEY not set');
if ((config.JWT_SECRET?.length ?? 32) < 32) log.warn('JWT_SECRET is short: use at least 32 random characters');

// Tables must exist before the first request. A failure stops the start, so the health check fails the deploy.
if (db) {
  try {
    const applied = await migrate(db);
    log.info('database ready', { applied });
  } catch (err) {
    log.error('migration failed', errorFields(err));
    process.exit(1);
  }
}

const nowSec = () => Math.floor(Date.now() / 1000);
if (db) {
  scheduler.register('nonce-cleanup', 60 * 60 * 1000, () => deleteExpiredNonces(db, nowSec()));
  // Ghost mode asked for while counted starts within a minute of the 24 hours ending.
  scheduler.register('ghosts', 60 * 1000, () => finishGhosts(db, nowSec()));
  scheduler.register('retention', 15 * 60 * 1000, () => deleteOldData(db, nowSec()), { runOnStart: true });
}
// Also at start, so a deploy does not leave a gap.
if (ingestor) scheduler.register('ingest', INGEST_EVERY_MS, () => ingestor.run(), { runOnStart: true });
if (fundingJob) scheduler.register('funding', FUNDING_EVERY_MS, () => fundingJob.run(), { runOnStart: true });
if (holdings) scheduler.register('holdings', HOLDINGS_EVERY_MS, () => holdings.run(), { runOnStart: true });
// The first fill takes over half an hour, so the job is often still running when its next turn comes. That is fine.
if (pulse) {
  scheduler.register('pulse-read', PULSE_EVERY_MS, () => pulse.read(), { runOnStart: true });
  scheduler.register('pulse-fill', PULSE_EVERY_MS, () => pulse.fill(), { runOnStart: true });
}

const server = serve({ fetch: app.fetch, port: config.PORT, hostname: '0.0.0.0' }, (info) => {
  log.info('thermal-api listening', { version: VERSION, port: info.port, config: describeConfig(config) });
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info('shutting down', { signal });
  const force = setTimeout(() => {
    log.error('forced exit after timeout');
    process.exit(1);
  }, 10_000);
  force.unref();
  pulse?.stop();
  try {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await Promise.all([scheduler.stop(), ingestor?.stop()]);
    await db?.close();
    log.info('shutdown complete');
    process.exit(0);
  } catch (err) {
    log.error('shutdown error', errorFields(err));
    process.exit(1);
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (err) => log.error('unhandled rejection', errorFields(err)));
