import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/types.js';
import { silentLogger } from '../src/lib/logger.js';
import { VERSION } from '../src/version.js';
import { brokenDb, createTestDb } from './helpers/pglite.js';

describe('GET /v1/health', () => {
  let db: Db;

  beforeAll(async () => {
    ({ db } = await createTestDb());
  });
  afterAll(async () => {
    await db.close();
  });

  it('reports unconfigured db when none is given', async () => {
    const app = createApp({ logger: silentLogger });
    const res = await app.request('/v1/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: VERSION, db: 'unconfigured' });
  });

  it('reports db ok with a working database', async () => {
    const app = createApp({ db, logger: silentLogger });
    const res = await app.request('/v1/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: VERSION, db: 'ok' });
  });

  it('reports db down but stays 200 when the database fails', async () => {
    const app = createApp({ db: brokenDb, logger: silentLogger });
    const res = await app.request('/v1/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, db: 'down' });
  });

  it('reports db down when the probe hangs', async () => {
    const hanging: Db = { ...brokenDb, query: () => new Promise(() => {}) };
    const app = createApp({ db: hanging, logger: silentLogger });
    const start = Date.now();
    const res = await app.request('/v1/health');
    expect(await res.json()).toMatchObject({ db: 'down' });
    expect(Date.now() - start).toBeLessThan(5000);
  });

  it('returns version from package.json', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('sets secure headers', async () => {
    const app = createApp({ logger: silentLogger });
    const res = await app.request('/v1/health');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBeTruthy();
  });
});
