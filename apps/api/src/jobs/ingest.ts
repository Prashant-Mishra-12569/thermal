import { netBuys } from '@thermal/shared';
import { getIngestUser, listDueUsers, saveIngest, type IngestUser } from '../db/trades.js';
import type { Db } from '../db/types.js';
import { shortAddress } from '../lib/address.js';
import { createLimit } from '../lib/limit.js';
import type { Logger } from '../lib/logger.js';
import { CoinGeckoError, MAX_TRADE_SPAN_MS, type CoinGeckoService } from '../services/coingecko.js';
import { hasTradeHistory } from '../services/tier.js';

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

export const INGEST_EVERY_MS = 5 * MINUTE * 1000;
const FAST = 5 * MINUTE;
const SLOW = 30 * MINUTE;
const BACKFILL = 7 * DAY;
/**
 * Re-read the last 15 minutes each time, because CoinGecko can list a trade a few minutes late. Three
 * ingest rounds is a wide margin, and it is free: a call costs 1 credit whatever its range.
 */
const OVERLAP = 15 * MINUTE;
/** Runs start on a 5 minute timer and cursors are cut to the minute, so allow for a little drift. */
const DRIFT = MINUTE;

const CLOCK_SLACK = 5;

const CONCURRENCY = 3;
const PER_PAGE = 300;
/** Stops a bot wallet from using up the quota. */
const MAX_PAGES = 10;
/** Analyst plan. */
const CALLS_PER_MINUTE = 500;

export interface Ingestor {
  /** Read every wallet that is due. */
  run(): Promise<void>;
  /** Read one wallet now: 7 days the first time, else since the last run. Never throws. */
  ingest(wallet: string): Promise<void>;
  /** Same, but only when the last read is more than 5 minutes old. */
  catchUp(wallet: string): Promise<void>;
  /** Start nothing new and wait for reads in progress. */
  stop(): Promise<void>;
}

export interface IngestDeps {
  db: Db;
  coingecko: Pick<CoinGeckoService, 'getWalletTrades'>;
  logger: Logger;
  /** Epoch ms. */
  now?: () => number;
}

type Outcome = 'saved' | 'skipped' | 'failed' | 'rate_limited';

export function createIngestor({ db, coingecko, logger, now = Date.now }: IngestDeps): Ingestor {
  const nowSec = () => Math.floor(now() / 1000);
  const limit = createLimit(CONCURRENCY);
  const inflight = new Map<string, Promise<Outcome>>();
  let stopped = false;

  async function readAndSave({ wallet, tier, cursor }: IngestUser): Promise<Outcome> {
    // CoinGecko takes whole minutes and rejects the future, so leave room for clock differences.
    const to = Math.floor((nowSec() - CLOCK_SLACK) / MINUTE) * MINUTE;
    const oldest = to - BACKFILL;
    // Explorers have almost no trades, so one call covers the full 30 days their tier check needs.
    const from =
      tier === 'explorer' ? to - MAX_TRADE_SPAN_MS / 1000 : Math.max(oldest, cursor === null ? 0 : cursor - OVERLAP);

    let pages = 0;
    let cut = false;
    const read = await coingecko.getWalletTrades(wallet, {
      from: new Date(Math.min(from, to) * 1000),
      to: new Date(to * 1000),
      perPage: PER_PAGE,
      maxPages: MAX_PAGES,
      stopWhen: () => (cut = ++pages >= MAX_PAGES),
    });
    // Newest first, so a cut loses the oldest trades. The last transaction may be incomplete: leave it out.
    const lastTx = read.at(-1)?.tx_hash;
    const trades = cut ? read.filter((t) => t.tx_hash !== lastTx) : read;
    if (cut) logger.warn('ingest: too many trades, oldest skipped', { wallet: shortAddress(wallet), rows: read.length });

    const saved = await saveIngest(db, wallet, {
      txHashes: [...new Set(trades.flatMap((t) => t.tx_hash ?? []))],
      buys: netBuys(trades).filter((b) => b.blockTs > oldest),
      cursor: to,
      upgrade: tier === 'explorer' && hasTradeHistory(trades),
    });
    return saved ? 'saved' : 'skipped';
  }

  /** One read per wallet at a time; a second caller shares the first one's result. */
  function ingestOne(wallet: string): Promise<Outcome> {
    const running = inflight.get(wallet);
    if (running) return running;
    const task = limit(async (): Promise<Outcome> => {
      if (stopped) return 'skipped';
      try {
        const user = await getIngestUser(db, wallet);
        return user ? await readAndSave(user) : 'skipped';
      } catch (err) {
        const code = err instanceof CoinGeckoError ? err.code : err instanceof Error ? err.name : 'UNKNOWN';
        logger.warn('ingest failed', { wallet: shortAddress(wallet), code });
        return code === 'RATE_LIMITED' ? 'rate_limited' : 'failed';
      }
    }).finally(() => inflight.delete(wallet));
    inflight.set(wallet, task);
    return task;
  }

  return {
    async run() {
      const t = nowSec();
      const queue = await listDueUsers(db, {
        activeSince: t - DAY,
        fastSince: t - 30 * MINUTE,
        fastDue: t - FAST + DRIFT,
        slowDue: t - SLOW + DRIFT,
      });
      const due = queue.length;
      if (!due) return;
      // At least one call each.
      if (due > CALLS_PER_MINUTE / 2) logger.warn('ingest: run needs more than half of the per-minute limit', { due });

      const count: Record<Outcome, number> = { saved: 0, skipped: 0, failed: 0, rate_limited: 0 };
      await Promise.all(
        Array.from({ length: CONCURRENCY }, async () => {
          while (!stopped && !count.rate_limited) {
            const user = queue.shift();
            if (!user) return;
            count[await ingestOne(user.wallet)]++;
          }
        }),
      );
      if (count.rate_limited) logger.warn('ingest: rate limited, the rest waits for the next run', { left: queue.length });
      logger.info('ingest done', { due, saved: count.saved, failed: count.failed });
    },

    async ingest(wallet) {
      await ingestOne(wallet);
    },

    async catchUp(wallet) {
      const user = await getIngestUser(db, wallet);
      if (user && (user.cursor === null || user.cursor < nowSec() - FAST)) await ingestOne(wallet);
    },

    async stop() {
      stopped = true;
      await Promise.allSettled(inflight.values());
    },
  };
}
