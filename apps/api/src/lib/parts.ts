import { TtlCache } from './cache.js';
import { within } from './timeout.js';

const WAIT_MS = 7_000;
/** Pause after a failure, so an upstream that is down is not asked on every request. */
const PAUSE_MS = 10_000;

export interface Part<T> {
  value: T;
  /** Epoch ms when it was loaded. */
  at: number;
  /** True for an older copy, served because loading a new one failed. */
  stale: boolean;
}

export interface PartCacheOptions {
  /** Served without asking again. */
  freshMs: number;
  /** Served, marked stale, when loading fails. */
  keepMs: number;
  now: () => number;
  waitMs?: number;
  maxEntries?: number;
}

/** Cache for one part of an answer. A part that cannot be loaded is an older copy or null, never an error. */
export class PartCache<T> {
  private readonly kept: TtlCache<{ value: T; at: number }>;
  private readonly paused: TtlCache<true>;
  private readonly loading = new Map<string, Promise<{ value: T; at: number }>>();

  constructor(private readonly options: PartCacheOptions) {
    const { now, maxEntries = 2000 } = options;
    this.kept = new TtlCache({ maxEntries, now });
    this.paused = new TtlCache({ maxEntries, now });
  }

  async get(key: string, load: () => Promise<T>): Promise<Part<T> | null> {
    const { freshMs, now, waitMs = WAIT_MS } = this.options;
    const old = this.kept.get(key);
    if (old && now() - old.at < freshMs) return { ...old, stale: false };
    const fallback = old ? { ...old, stale: true } : null;
    if (this.paused.has(key)) return fallback;
    const fresh = this.start(key, load).then(
      (entry) => ({ ...entry, stale: false }),
      () => fallback,
    );
    return within(fresh, waitMs, () => fallback);
  }

  private start(key: string, load: () => Promise<T>): Promise<{ value: T; at: number }> {
    const running = this.loading.get(key);
    if (running) return running;
    const task = (async () => {
      try {
        const entry = { value: await load(), at: this.options.now() };
        this.kept.set(key, entry, this.options.keepMs);
        return entry;
      } catch (err) {
        this.paused.set(key, true, PAUSE_MS);
        throw err;
      } finally {
        this.loading.delete(key);
      }
    })();
    this.loading.set(key, task);
    return task;
  }
}
