import { countDistinctTrades } from '@thermal/shared';
import {
  addToSample,
  chargeCredits,
  countSample,
  keepNew,
  listDueSample,
  pruneSample,
  removeFromSample,
  saveSampleRead,
  takeCredit,
  type Budget,
  type BudgetLimits,
  type Candidate,
} from '../db/pulse.js';
import type { Db } from '../db/types.js';
import type { Logger } from '../lib/logger.js';
import { optOutId } from '../lib/optout.js';
import { CoinGeckoError, type CoinGeckoService } from '../services/coingecko.js';
import type { HolderService } from '../services/holders.js';
import { READ_BACK, READ_OVERLAP, readableUntil, readTrades } from '../services/trades.js';

/**
 * Fills "What Seeker owners are buying" from a random sample of Seeker owners' public trades.
 * The sample never reaches a log or a response: only counts are logged here.
 */

const MINUTE = 60;
export const PULSE_EVERY_MS = 5 * MINUTE * 1000;

export const SAMPLE_SIZE = 250;
/** Often enough that the last hour is mostly read, and well inside the plan's credits. */
const READ_EVERY = 45 * MINUTE;
/** Runs start on a 5 minute timer, so allow for a little drift. */
const DRIFT = MINUTE;
/**
 * More than 25 trades a day, every day of the week, is a program at work. Among 97 sampled owners who
 * traded, none made between 156 and 205 trades in a week, and the 21 above that made almost no buys of $5 or more.
 */
const MAX_TRADES_A_WEEK = 25 * 7;
const MAX_PAGES = 3;
/** The pace is set in services/holders; this only keeps slow answers from lowering it. */
const CONCURRENCY = 8;
/** Wallets a run may read when they have to be read from the beginning. */
const CATCH_UP = 50;
/** Failures in a row that end a run: CoinGecko is probably down. */
const MAX_FAILURES = 5;
/** A wallet that could not be read waits this long, so it does not take the place of others. */
const RETRY_AFTER = 30 * MINUTE;
/** Ends a run when no Seeker owners are found at all. */
const MAX_EMPTY_PICKS = 3;

/**
 * CoinGecko credits. With 250 wallets read every 45 minutes, reading takes 8,000 a day. Finding a wallet takes
 * about 7, so the first fill takes about 1,800 and replacements up to 200 a day. Together about 250,000 a month,
 * half of the Analyst plan's 500,000, so the other half is left for people using the app.
 */
const BUDGETS: Record<'read' | 'sample', BudgetLimits> = {
  read: { max: SAMPLE_SIZE * 2, perDay: (SAMPLE_SIZE * 24 * 60 * MINUTE) / READ_EVERY },
  sample: { max: SAMPLE_SIZE * 10, perDay: 200 },
};

export interface Pulse {
  /** Drop wallets that went quiet and find new ones until the sample is full. Never throws. */
  fill(): Promise<void>;
  /** Read the trades of the wallets whose turn it is. Never throws. */
  read(): Promise<void>;
  /** Makes both end soon. */
  stop(): void;
}

export interface PulseDeps {
  db: Db;
  coingecko: Pick<CoinGeckoService, 'getWalletTrades'>;
  holders: HolderService;
  logger: Logger;
  /** Protects the list of wallets that must not be sampled. */
  secret: string;
  /** Epoch ms. */
  now?: () => number;
  sampleSize?: number;
}

/** Codes and names only: a message could contain an address. */
const errorCode = (err: unknown) =>
  err instanceof Error && typeof (err as { code?: unknown }).code === 'string'
    ? (err as unknown as { code: string }).code
    : err instanceof Error
      ? err.name
      : 'UNKNOWN';

export function createPulse(deps: PulseDeps): Pulse {
  const { db, coingecko, holders, logger, secret, now = Date.now, sampleSize = SAMPLE_SIZE } = deps;
  const nowSec = () => Math.floor(now() / 1000);
  const take = (kind: keyof typeof BUDGETS) => takeCredit(db, kind, BUDGETS[kind], nowSec());
  /** Wallets that could not be read lately, with the time. */
  const failedAt = new Map<string, number>();
  let stopped = false;

  async function fillSample(count: { checked: number; active: number; added: number; failed: number }) {
    const removed = await pruneSample(db, nowSec() - READ_BACK);
    let missing = sampleSize - (await countSample(db));
    let end: string | null = null;
    let failuresInRow = 0;
    const going = () => !stopped && !end && missing > 0;

    async function check(candidate: Candidate): Promise<void> {
      count.checked++;
      // Free of CoinGecko credits, and rules out about 7 in 8.
      const last = await holders.lastActive(candidate.wallet);
      const to = readableUntil(nowSec());
      if (last === null || last <= to - READ_BACK || !going()) return;
      if (!(await take('sample'))) {
        end = 'no credits left for now';
        return;
      }
      count.active++;
      try {
        const read = await readTrades(coingecko, candidate.wallet, {
          from: to - READ_BACK,
          to,
          maxPages: MAX_PAGES,
          enough: (trades) => countDistinctTrades(trades) > MAX_TRADES_A_WEEK,
        });
        failuresInRow = 0;
        await chargeCredits(db, 'sample', read.pages - 1);
        // Recent buys are the only condition. Which tokens they were never matters.
        if (!read.buys.length || read.cut || countDistinctTrades(read.trades) > MAX_TRADES_A_WEEK) return;
        if (!going()) return;
        missing--;
        const added = await addToSample(db, candidate, { ...read, cursor: to }, nowSec());
        if (added) count.added++;
        else missing++;
      } catch (err) {
        if (!(err instanceof CoinGeckoError)) throw err;
        count.failed++;
        if (err.code === 'RATE_LIMITED') end = 'rate limited';
        else if (++failuresInRow >= MAX_FAILURES) end = 'too many failures';
      }
    }

    let emptyPicks = 0;
    while (going()) {
      const wallets = await holders.pick();
      emptyPicks = wallets.length ? 0 : emptyPicks + 1;
      if (emptyPicks >= MAX_EMPTY_PICKS) end = 'no owners found';
      const fresh = await keepNew(db, wallets.map((wallet) => ({ wallet, optOutId: optOutId(secret, wallet) })));
      const checks = Array.from({ length: CONCURRENCY }, async () => {
        while (going()) {
          const candidate = fresh.shift();
          if (!candidate) return;
          await check(candidate);
        }
      });
      // Wait for all of them, so nothing is still running when this ends.
      const failure = (await Promise.allSettled(checks)).find((r) => r.status === 'rejected');
      if (failure) throw failure.reason;
    }
    if (end) logger.warn('pulse: sampling paused', { reason: end });
    if (removed || count.checked) logger.info('pulse: sample', { size: await countSample(db), removed, ...count });
  }

  async function readSample() {
    const size = await countSample(db);
    // Half as much again as an even spread needs, so it catches up after a break without a burst.
    const most = Math.ceil((size * PULSE_EVERY_MS * 1.5) / (READ_EVERY * 1000));
    for (const [wallet, at] of failedAt) if (at <= nowSec() - RETRY_AFTER) failedAt.delete(wallet);
    const all = await listDueSample(db, nowSec() - READ_EVERY + DRIFT);
    const ready = all.filter((w) => !failedAt.has(w.wallet));
    // After a change that needs the whole week again, counts are off until everyone was read. So that goes faster.
    const behind = ready.filter((w) => w.cursor === 0).length;
    const due = ready.slice(0, Math.max(most, Math.min(CATCH_UP, behind)));
    const count = { due: due.length, saved: 0, failed: 0 };
    let failuresInRow = 0;
    for (const { wallet, cursor } of due) {
      if (stopped) break;
      if (!(await take('read'))) {
        logger.warn('pulse: no credits left for reading for now');
        break;
      }
      const to = readableUntil(nowSec());
      try {
        const read = await readTrades(coingecko, wallet, {
          from: Math.max(to - READ_BACK, cursor - READ_OVERLAP),
          to,
          maxPages: MAX_PAGES,
        });
        failuresInRow = 0;
        await chargeCredits(db, 'read', read.pages - 1);
        if (read.cut || countDistinctTrades(read.trades) > MAX_TRADES_A_WEEK) await removeFromSample(db, wallet);
        else await saveSampleRead(db, wallet, { ...read, cursor: to });
        count.saved++;
      } catch (err) {
        if (!(err instanceof CoinGeckoError)) throw err;
        count.failed++;
        failedAt.set(wallet, nowSec());
        // The rest waits for the next run. People using the app come first.
        if (err.code === 'RATE_LIMITED' || ++failuresInRow >= MAX_FAILURES) {
          logger.warn('pulse: reading paused', { code: err.code });
          break;
        }
      }
    }
    if (due.length) logger.info('pulse: read', count);
  }

  const guarded = (job: string, run: () => Promise<void>) => async () => {
    try {
      await run();
    } catch (err) {
      logger.warn('pulse failed, trying again at the next run', { job, code: errorCode(err) });
    }
  };

  return {
    fill: guarded('fill', () => fillSample({ checked: 0, active: 0, added: 0, failed: 0 })),
    read: guarded('read', readSample),
    stop: () => void (stopped = true),
  };
}
