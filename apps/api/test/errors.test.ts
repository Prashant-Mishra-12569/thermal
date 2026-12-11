import { describe, expect, it } from 'vitest';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { ApiError, codeForStatus } from '../src/lib/errors.js';
import type { Logger } from '../src/lib/logger.js';
import { silentLogger } from '../src/lib/logger.js';

function capture(): { logger: Logger; lines: { msg: string; fields?: Record<string, unknown> }[] } {
  const lines: { msg: string; fields?: Record<string, unknown> }[] = [];
  const push = (msg: string, fields?: Record<string, unknown>) => {
    lines.push(fields ? { msg, fields } : { msg });
  };
  return { logger: { info: push, warn: push, error: push }, lines };
}

describe('error handling', () => {
  it('returns NOT_FOUND shape for unknown routes', async () => {
    const app = createApp({ logger: silentLogger });
    const res = await app.request('/nope');
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });

  it('returns NOT_FOUND for wrong method on a known path', async () => {
    const app = createApp({ logger: silentLogger });
    const res = await app.request('/v1/health', { method: 'POST' });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });

  it('maps ApiError to its status, code, message and headers', async () => {
    const app = createApp({ logger: silentLogger });
    app.get('/boom', () => {
      throw new ApiError(409, 'CONFLICT', 'Already exists', { 'X-Test': '1' });
    });
    const res = await app.request('/boom');
    expect(res.status).toBe(409);
    expect(res.headers.get('x-test')).toBe('1');
    expect(await res.json()).toEqual({ error: { code: 'CONFLICT', message: 'Already exists' } });
  });

  it('maps ZodError to VALIDATION_ERROR 400', async () => {
    const app = createApp({ logger: silentLogger });
    app.get('/zod', () => {
      z.object({ mint: z.string() }).parse({});
      return new Response('unreachable');
    });
    const res = await app.request('/zod');
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message).toContain('mint');
  });

  it('maps HTTPException to a uniform body', async () => {
    const app = createApp({ logger: silentLogger });
    app.get('/http', () => {
      throw new HTTPException(401, { message: 'No session' });
    });
    const res = await app.request('/http');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: 'UNAUTHORIZED', message: 'No session' } });
  });

  it('hides internals of unexpected errors and never returns a stack', async () => {
    const { logger, lines } = capture();
    const app = createApp({ logger });
    app.get('/crash', () => {
      throw new Error('secret db password in message');
    });
    const res = await app.request('/crash');
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: 'INTERNAL', message: 'Internal error' } });
    expect(text).not.toContain('secret');
    expect(text).not.toContain('at ');
    expect(lines.some((l) => l.msg === 'unhandled error')).toBe(true);
  });

  it('codeForStatus falls back sensibly', () => {
    expect(codeForStatus(404)).toBe('NOT_FOUND');
    expect(codeForStatus(418)).toBe('BAD_REQUEST');
    expect(codeForStatus(504)).toBe('INTERNAL');
  });
});

describe('request logging', () => {
  it('logs method, route pattern, status and ms without query string or params', async () => {
    const { logger, lines } = capture();
    const app = createApp({ logger });
    app.get('/v1/wallet/:address', (c) => c.json({ ok: true }));
    await app.request('/v1/wallet/SECRETADDR123?token=abc');
    const entry = lines.find((l) => l.msg === 'request');
    expect(entry?.fields).toMatchObject({ method: 'GET', path: '/v1/wallet/:address', status: 200 });
    expect(typeof entry?.fields?.ms).toBe('number');
    expect(JSON.stringify(lines)).not.toContain('SECRETADDR123');
    expect(JSON.stringify(lines)).not.toContain('token=abc');
  });

  it('does not log raw paths for unmatched routes', async () => {
    const { logger, lines } = capture();
    const app = createApp({ logger });
    await app.request('/v1/unknown/SECRETADDR123');
    const entry = lines.find((l) => l.msg === 'request');
    expect(entry?.fields).toMatchObject({ path: '(unmatched)', status: 404 });
    expect(JSON.stringify(lines)).not.toContain('SECRETADDR123');
  });
});
