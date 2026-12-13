import type { Context, MiddlewareHandler } from 'hono';
import { ApiError } from './errors.js';

export interface LimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Epoch ms when the current window resets. */
  resetAt: number;
}

export interface FixedWindowOptions {
  limit: number;
  windowMs: number;
  /** Prune expired keys once the map grows past this. Default 10000. */
  maxKeys?: number;
  now?: () => number;
}

/** In-memory fixed-window limiter keyed by string. Single-instance only. */
export class FixedWindowLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(options: FixedWindowOptions) {
    if (options.limit < 1) throw new Error('limit must be >= 1');
    if (options.windowMs < 1) throw new Error('windowMs must be >= 1');
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.maxKeys = options.maxKeys ?? 10_000;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.windows.size;
  }

  hit(key: string): LimitResult {
    const now = this.now();
    let w = this.windows.get(key);
    if (!w || w.resetAt <= now) {
      if (!w && this.windows.size >= this.maxKeys) this.prune(now);
      w = { count: 0, resetAt: now + this.windowMs };
      this.windows.set(key, w);
    }
    w.count += 1;
    const allowed = w.count <= this.limit;
    return { allowed, limit: this.limit, remaining: Math.max(0, this.limit - w.count), resetAt: w.resetAt };
  }

  reset(key?: string): void {
    if (key === undefined) this.windows.clear();
    else this.windows.delete(key);
  }

  private prune(now: number): void {
    for (const [k, w] of this.windows) if (w.resetAt <= now) this.windows.delete(k);
    // Still full: drop oldest keys so memory stays bounded.
    while (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next().value;
      if (oldest === undefined) break;
      this.windows.delete(oldest);
    }
  }
}

export interface RateLimitOptions {
  key: (c: Context) => string;
  limit: number;
  windowMs: number;
  /** Bucket name so separate limiters never share counts. */
  name?: string;
  now?: () => number;
}

/**
 * The address the request really came from. Anyone can send an X-Forwarded-For header, and its first entry is
 * whatever the sender typed, so it is never used. Our host puts the real address in X-Real-IP and overwrites what
 * a client sent there. Without a proxy in front, the connection itself knows.
 */
export function clientIp(c: Context): string {
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return network(c.req.header('x-real-ip')?.trim() || incoming?.socket?.remoteAddress || 'unknown');
}

/** One home or phone gets a whole IPv6 network, so its first four groups count as one address. */
function network(ip: string): string {
  if (!ip.includes(':') || ip.startsWith('::ffff:')) return ip;
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail.split(':').filter(Boolean);
  const groups = [...left, ...Array.from({ length: Math.max(0, 8 - left.length - right.length) }, () => '0'), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

export function rateLimit(options: RateLimitOptions): MiddlewareHandler {
  const limiter = new FixedWindowLimiter({
    limit: options.limit,
    windowMs: options.windowMs,
    ...(options.now ? { now: options.now } : {}),
  });
  const prefix = options.name ? `${options.name}:` : '';
  const now = options.now ?? Date.now;

  return async (c, next) => {
    const result = limiter.hit(prefix + options.key(c));
    const resetSec = Math.max(0, Math.ceil((result.resetAt - now()) / 1000));
    const headers = {
      'RateLimit-Limit': String(result.limit),
      'RateLimit-Remaining': String(result.remaining),
      'RateLimit-Reset': String(resetSec),
    };
    if (!result.allowed) {
      throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.', {
        ...headers,
        'Retry-After': String(Math.max(1, resetSec)),
      });
    }
    await next();
    for (const [k, v] of Object.entries(headers)) c.res.headers.set(k, v);
  };
}
