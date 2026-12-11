import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scheduler } from '../src/jobs/scheduler.js';
import type { Logger } from '../src/lib/logger.js';
import { silentLogger } from '../src/lib/logger.js';

describe('Scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs a job every interval', async () => {
    const s = new Scheduler(silentLogger);
    const fn = vi.fn();
    s.register('tick', 1000, fn);
    await vi.advanceTimersByTimeAsync(3500);
    expect(fn).toHaveBeenCalledTimes(3);
    await s.stop();
  });

  it('runOnStart runs immediately', async () => {
    const s = new Scheduler(silentLogger);
    const fn = vi.fn();
    s.register('now', 1000, fn, { runOnStart: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(fn).toHaveBeenCalledTimes(1);
    await s.stop();
  });

  it('never overlaps runs of the same job', async () => {
    const s = new Scheduler(silentLogger);
    let active = 0;
    let maxActive = 0;
    const fn = vi.fn(async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 2500));
      active--;
    });
    s.register('slow', 1000, fn);
    await vi.advanceTimersByTimeAsync(1000); // run 1 starts
    expect(s.isRunning('slow')).toBe(true);
    await vi.advanceTimersByTimeAsync(2000); // ticks at 2s, 3s skipped
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000); // run 1 done at 3.5s; tick at 4s starts run 2
    expect(fn).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
    const stopped = s.stop();
    await vi.advanceTimersByTimeAsync(3000);
    await stopped;
  });

  it('catches and logs errors and keeps scheduling', async () => {
    const errors: string[] = [];
    const logger: Logger = { ...silentLogger, error: (msg, f) => errors.push(`${msg}:${String(f?.job)}`) };
    const s = new Scheduler(logger);
    const fn = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('sync boom');
      })
      .mockRejectedValueOnce(new Error('async boom'))
      .mockResolvedValue(undefined);
    s.register('flaky', 1000, fn);
    await vi.advanceTimersByTimeAsync(3000);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(errors).toEqual(['job failed:flaky', 'job failed:flaky']);
    expect(s.isRunning('flaky')).toBe(false);
    await s.stop();
  });

  it('rejects duplicate names and bad intervals', async () => {
    const s = new Scheduler(silentLogger);
    s.register('a', 1000, () => {});
    expect(() => s.register('a', 1000, () => {})).toThrow(/already registered/);
    expect(() => s.register('b', 0, () => {})).toThrow();
    expect(s.names()).toEqual(['a']);
    await s.stop();
  });

  it('stop clears timers and waits for in-flight runs', async () => {
    const s = new Scheduler(silentLogger);
    let finished = false;
    const fn = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 500));
      finished = true;
    });
    s.register('job', 1000, fn);
    await vi.advanceTimersByTimeAsync(1000);
    const stopped = s.stop();
    await vi.advanceTimersByTimeAsync(500);
    await stopped;
    expect(finished).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(await s.run('job')).toBe(false);
    expect(() => s.register('late', 1000, () => {})).toThrow(/stopped/);
  });

  it('run() returns false for unknown jobs', async () => {
    const s = new Scheduler(silentLogger);
    expect(await s.run('missing')).toBe(false);
    await s.stop();
  });
});
