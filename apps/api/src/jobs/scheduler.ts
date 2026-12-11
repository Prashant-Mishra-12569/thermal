import { errorFields, type Logger, consoleLogger } from '../lib/logger.js';

export type JobFn = () => Promise<void> | void;

export interface RegisterOptions {
  /** Also run once right after registering. Default false. */
  runOnStart?: boolean;
}

interface Job {
  name: string;
  everyMs: number;
  fn: JobFn;
  timer: ReturnType<typeof setInterval>;
  running: Promise<void> | null;
}

/** Minimal in-process interval scheduler. A job never overlaps itself; errors are logged, not thrown. */
export class Scheduler {
  private readonly jobs = new Map<string, Job>();
  private stopped = false;

  constructor(private readonly logger: Logger = consoleLogger) {}

  register(name: string, everyMs: number, fn: JobFn, options: RegisterOptions = {}): void {
    if (this.stopped) throw new Error('Scheduler is stopped');
    if (this.jobs.has(name)) throw new Error(`Job already registered: ${name}`);
    if (!Number.isFinite(everyMs) || everyMs <= 0) throw new Error('everyMs must be > 0');
    const timer = setInterval(() => void this.run(name), everyMs);
    timer.unref?.();
    this.jobs.set(name, { name, everyMs, fn, timer, running: null });
    if (options.runOnStart) void this.run(name);
  }

  names(): string[] {
    return [...this.jobs.keys()];
  }

  isRunning(name: string): boolean {
    return this.jobs.get(name)?.running != null;
  }

  /** Run a job now. Returns false if it is unknown, already running, or the scheduler is stopped. */
  async run(name: string): Promise<boolean> {
    const job = this.jobs.get(name);
    if (!job || this.stopped) return false;
    if (job.running) {
      this.logger.warn('job skipped, previous run still active', { job: name });
      return false;
    }
    const started = Date.now();
    job.running = (async () => {
      try {
        // Defer so a synchronous throw still lands after `running` is set.
        await Promise.resolve().then(job.fn);
        this.logger.info('job done', { job: name, ms: Date.now() - started });
      } catch (err) {
        this.logger.error('job failed', { job: name, ms: Date.now() - started, ...errorFields(err) });
      } finally {
        job.running = null;
      }
    })();
    await job.running;
    return true;
  }

  /** Stop all timers and wait for in-flight runs to finish. */
  async stop(): Promise<void> {
    this.stopped = true;
    const inflight: Promise<void>[] = [];
    for (const job of this.jobs.values()) {
      clearInterval(job.timer);
      if (job.running) inflight.push(job.running);
    }
    await Promise.allSettled(inflight);
  }
}
