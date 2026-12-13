import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { silentLogger } from '../src/lib/logger.js';
import { clientIp, FixedWindowLimiter, rateLimit } from '../src/lib/ratelimit.js';

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('FixedWindowLimiter', () => {
  it('allows up to limit then blocks until the window resets', () => {
    const c = clock();
    const lim = new FixedWindowLimiter({ limit: 2, windowMs: 1000, now: c.now });
    expect(lim.hit('a')).toMatchObject({ allowed: true, remaining: 1 });
    expect(lim.hit('a')).toMatchObject({ allowed: true, remaining: 0 });
    expect(lim.hit('a')).toMatchObject({ allowed: false, remaining: 0 });
    c.advance(1000);
    expect(lim.hit('a')).toMatchObject({ allowed: true, remaining: 1 });
  });

  it('keeps keys independent', () => {
    const lim = new FixedWindowLimiter({ limit: 1, windowMs: 1000 });
    expect(lim.hit('a').allowed).toBe(true);
    expect(lim.hit('b').allowed).toBe(true);
    expect(lim.hit('a').allowed).toBe(false);
  });

  it('stays bounded in memory', () => {
    const c = clock();
    const lim = new FixedWindowLimiter({ limit: 1, windowMs: 1000, maxKeys: 3, now: c.now });
    for (let i = 0; i < 10; i++) lim.hit(`k${i}`);
    expect(lim.size).toBeLessThanOrEqual(3);
  });

  it('rejects invalid options', () => {
    expect(() => new FixedWindowLimiter({ limit: 0, windowMs: 1000 })).toThrow();
    expect(() => new FixedWindowLimiter({ limit: 1, windowMs: 0 })).toThrow();
  });

  it('reset clears a key', () => {
    const lim = new FixedWindowLimiter({ limit: 1, windowMs: 1000 });
    lim.hit('a');
    lim.reset('a');
    expect(lim.hit('a').allowed).toBe(true);
  });
});

describe('rateLimit middleware', () => {
  function build(now: () => number) {
    const app = createApp({ logger: silentLogger });
    app.get('/limited', rateLimit({ key: (c) => c.req.header('x-key') ?? 'anon', limit: 2, windowMs: 60_000, now }), (c) =>
      c.json({ ok: true }),
    );
    return app;
  }

  it('returns 429 RATE_LIMITED with Retry-After once over the limit', async () => {
    const c = clock();
    const app = build(c.now);
    const h = { headers: { 'x-key': 'u1' } };
    const r1 = await app.request('/limited', h);
    expect(r1.status).toBe(200);
    expect(r1.headers.get('ratelimit-remaining')).toBe('1');
    expect((await app.request('/limited', h)).status).toBe(200);
    const r3 = await app.request('/limited', h);
    expect(r3.status).toBe(429);
    expect(r3.headers.get('retry-after')).toBe('60');
    expect(await r3.json()).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again shortly.' },
    });
    // Other keys are unaffected.
    expect((await app.request('/limited', { headers: { 'x-key': 'u2' } })).status).toBe(200);
    c.advance(60_000);
    expect((await app.request('/limited', h)).status).toBe(200);
  });

  describe('clientIp', () => {
    const app = new Hono();
    app.get('/ip', (c) => c.text(clientIp(c)));
    const ip = async (headers: Record<string, string>, remoteAddress?: string) =>
      (await app.request('/ip', { headers }, remoteAddress ? { incoming: { socket: { remoteAddress } } } : {})).text();

    it('never believes what the sender typed', async () => {
      expect(await ip({ 'x-forwarded-for': '1.1.1.1' }, '10.0.0.9')).toBe('10.0.0.9');
      expect(await ip({ 'x-forwarded-for': '1.1.1.1', 'x-real-ip': '203.0.113.7' }, '10.0.0.9')).toBe('203.0.113.7');
      expect(await ip({ 'x-forwarded-for': '1.1.1.1' })).toBe('unknown');
    });

    it('counts a whole IPv6 network as one', async () => {
      const a = await ip({ 'x-real-ip': '2001:db8:1:2:aaaa::1' });
      expect(a).toBe('2001:db8:1:2::/64');
      expect(await ip({ 'x-real-ip': '2001:0DB8:0001:0002:bbbb:cccc:dddd:eeee' })).toBe(a);
      expect(await ip({ 'x-real-ip': '2001:db8::1' })).toBe('2001:db8:0:0::/64');
      expect(await ip({ 'x-real-ip': '::ffff:10.0.0.1' })).toBe('::ffff:10.0.0.1');
    });
  });
});
