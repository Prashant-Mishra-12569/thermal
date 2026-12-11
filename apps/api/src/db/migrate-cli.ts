import { loadConfig } from '../config.js';
import { loadDotEnv } from '../env.js';
import { consoleLogger as log, errorFields } from '../lib/logger.js';
import { migrate } from './migrate.js';
import { createPostgresDb } from './postgres.js';

loadDotEnv();
const config = loadConfig();
if (!config.DATABASE_URL) {
  log.error('DATABASE_URL is not set');
  process.exit(1);
}

const db = createPostgresDb(config.DATABASE_URL, { max: 1 });
try {
  const applied = await migrate(db);
  log.info(applied.length ? 'migrations applied' : 'no pending migrations', { applied });
} catch (err) {
  log.error('migration failed', errorFields(err));
  process.exitCode = 1;
} finally {
  await db.close();
}
