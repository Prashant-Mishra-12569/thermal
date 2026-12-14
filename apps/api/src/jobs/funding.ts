import { listFundingDue, needsFunding, saveFunding } from '../db/funding.js';
import type { Db } from '../db/types.js';
import { errorFields, type Logger } from '../lib/logger.js';
import type { FundingService } from '../services/funding.js';

export const FUNDING_EVERY_MS = 5 * 60_000;
/** Wallets used in the last week. Others add no heat, so they can wait. */
const ACTIVE_WITHIN = 7 * 86_400;
/** A wallet with no SOL yet is looked at again after an hour. */
const RETRY_AFTER = 3600;
const BATCH = 40;
const AT_ONCE = 2;

export interface FundingJob {
  /** One batch of wallets never looked at. */
  run(): Promise<void>;
  /** Right after a sign-in, so a new wallet counts within seconds. Never throws. */
  check(wallet: string): Promise<void>;
}

export function createFundingJob(deps: { db: Db; funding: FundingService; logger: Logger; now?: () => number }): FundingJob {
  const { db, funding, logger } = deps;
  const nowSec = () => Math.floor((deps.now ?? Date.now)() / 1000);
  const busy = new Set<string>();

  async function one(wallet: string): Promise<void> {
    if (busy.has(wallet)) return;
    busy.add(wallet);
    try {
      const found = await funding.find(wallet);
      await saveFunding(db, wallet, found, nowSec());
    } finally {
      busy.delete(wallet);
    }
  }

  return {
    async run() {
      const now = nowSec();
      const due = await listFundingDue(db, { activeSince: now - ACTIVE_WITHIN, retryBefore: now - RETRY_AFTER, limit: BATCH });
      let failed = 0;
      for (let i = 0; i < due.length; i += AT_ONCE) {
        const results = await Promise.allSettled(due.slice(i, i + AT_ONCE).map(one));
        failed += results.filter((r) => r.status === 'rejected').length;
      }
      if (due.length) logger.info('funding checked', { wallets: due.length, failed });
    },
    async check(wallet) {
      try {
        if (await needsFunding(db, wallet, nowSec() - RETRY_AFTER)) await one(wallet);
      } catch (err) {
        logger.warn('funding check failed', errorFields(err));
      }
    },
  };
}
