import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { describeConfig, loadConfig } from './config.js';
import { createPostgresDb } from './db/postgres.js';
import type { Db } from './db/types.js';
import { loadDotEnv } from './env.js';
import { Scheduler } from './jobs/scheduler.js';
import { consoleLogger as log, errorFields } from './lib/logger.js';
import { VERSION } from './version.js';

loadDotEnv();
const config = loadConfig();
const db: Db | undefined = config.DATABASE_URL ? createPostgresDb(config.DATABASE_URL) : undefined;
const scheduler = new Scheduler(log);
const app = createApp({ ...(db ? { db } : {}), logger: log });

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
  try {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await scheduler.stop();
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
