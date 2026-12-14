import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listMigrations, migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { createTestDb } from './helpers/pglite.js';

const EXPECTED_TABLES = [
  'holdings',
  'nonces',
  'presence',
  'pulse_budget',
  'pulse_opt_outs',
  'pulse_sells',
  'pulse_trades',
  'pulse_wallets',
  'room_members',
  'rooms',
  'schema_migrations',
  'sells',
  'trades',
  'users',
];

describe('migrations', () => {
  let db: Db;

  beforeEach(async () => {
    ({ db } = await createTestDb());
  });
  afterEach(async () => {
    await db.close();
  });

  it('finds migration files in order', async () => {
    const files = await listMigrations();
    expect(files[0]).toBe('0001_init.sql');
    expect([...files].sort()).toEqual(files);
  });

  it('applies cleanly and creates every table', async () => {
    const applied = await migrate(db);
    expect(applied).toContain('0001_init.sql');
    const rows = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual(EXPECTED_TABLES);
  });

  it('is idempotent', async () => {
    await migrate(db);
    expect(await migrate(db)).toEqual([]);
    const rows = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations');
    expect(rows[0]?.n).toBe((await listMigrations()).length);
  });

  it('creates the expected indexes', async () => {
    await migrate(db);
    const rows = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE 'idx_%' ORDER BY indexname`,
    );
    expect(rows.map((r) => r.indexname)).toEqual([
      'idx_presence_r6',
      'idx_presence_r7',
      'idx_pulse_sells_ts',
      'idx_pulse_trades_token',
      'idx_sells_ts',
      'idx_trades_token',
      'idx_trades_wallet',
      'idx_users_funder',
    ]);
  });

  it('applies defaults, constraints and cascades', async () => {
    await migrate(db);
    await db.query(`INSERT INTO users (wallet, tier, last_active, created_at) VALUES ($1, 'wallet', 1, 1)`, ['w1']);
    const [user] = await db.query('SELECT * FROM users WHERE wallet = $1', ['w1']);
    expect(user).toMatchObject({
      skr_holder: false,
      ghost: false,
      area_res: 7,
    });

    await expect(
      db.query(`INSERT INTO users (wallet, tier, last_active, created_at) VALUES ('w2', 'admin', 1, 1)`),
    ).rejects.toThrow();

    await db.query(
      `INSERT INTO presence (wallet, h3_r7, h3_r6, h3_r5, h3_r4, updated_at) VALUES ('w1', 'a', 'b', 'c', 'd', 1)`,
    );
    await db.query(
      `INSERT INTO trades (tx_hash, wallet, token_mint, volume_usd, amount, pool, block_ts) VALUES ('t1', 'w1', 'm1', 1.5, 2, 'p', 1)`,
    );
    await db.query(`DELETE FROM users WHERE wallet = 'w1'`);
    const left = await db.query<{ n: number }>(
      `SELECT (SELECT count(*) FROM presence)::int + (SELECT count(*) FROM trades)::int AS n`,
    );
    expect(left[0]?.n).toBe(0);
  });

  it('rolls back a failing migration and records nothing for it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'thermal-mig-'));
    try {
      await writeFile(join(dir, '0001_ok.sql'), 'CREATE TABLE a (id INT PRIMARY KEY);');
      await writeFile(join(dir, '0002_bad.sql'), 'CREATE TABLE b (id INT); SELECT * FROM missing_table;');
      await expect(migrate(db, dir)).rejects.toThrow();
      const names = await db.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name');
      expect(names.map((r) => r.name)).toEqual(['0001_ok.sql']);
      const b = await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'b'`);
      expect(b).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
