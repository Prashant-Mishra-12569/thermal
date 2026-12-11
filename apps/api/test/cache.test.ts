import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from '../src/lib/cache.js';

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('TtlCache', () => {
  it('returns values before expiry and drops them after', () => {
    const c = clock();
    const cache = new TtlCache<number>({ now: c.now });
    cache.set('a', 1, 1000);
    expect(cache.get('a')).toBe(1);
    c.advance(999);
    expect(cache.get('a')).toBe(1);
    c.advance(1);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('treats ttl <= 0 as delete', () => {
    const cache = new TtlCache<number>();
    cache.set('a', 1, 1000);
    cache.set('a', 2, 0);
    expect(cache.has('a')).toBe(false);
  });

  it('evicts least recently used past maxEntries', () => {
    const cache = new TtlCache<number>({ maxEntries: 2 });
    cache.set('a', 1, 10_000);
    cache.set('b', 2, 10_000);
    cache.get('a'); // a is now most recent
    cache.set('c', 3, 10_000);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
    expect(cache.size).toBe(2);
  });

  it('delete and clear', () => {
    const cache = new TtlCache<number>();
    cache.set('a', 1, 1000);
    cache.set('b', 2, 1000);
    expect(cache.delete('a')).toBe(true);
    expect(cache.get('a')).toBeUndefined();
    cache.clear();
    expect(cache.size).toBe(0);
  });

  it('wrap computes once and caches', async () => {
    const c = clock();
    const cache = new TtlCache<string>({ now: c.now });
    const fn = vi.fn(async () => 'v');
    expect(await cache.wrap('k', 1000, fn)).toBe('v');
    expect(await cache.wrap('k', 1000, fn)).toBe('v');
    expect(fn).toHaveBeenCalledTimes(1);
    c.advance(1000);
    await cache.wrap('k', 1000, fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('wrap shares one in-flight call between concurrent callers', async () => {
    const cache = new TtlCache<number>();
    let resolve!: (v: number) => void;
    const fn = vi.fn(() => new Promise<number>((r) => (resolve = r)));
    const p1 = cache.wrap('k', 1000, fn);
    const p2 = cache.wrap('k', 1000, fn);
    resolve(42);
    expect(await Promise.all([p1, p2])).toEqual([42, 42]);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('wrap does not cache errors', async () => {
    const cache = new TtlCache<number>();
    const fn = vi.fn().mockRejectedValueOnce(new Error('upstream')).mockResolvedValueOnce(7);
    await expect(cache.wrap('k', 1000, fn)).rejects.toThrow('upstream');
    expect(await cache.wrap('k', 1000, fn)).toBe(7);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
