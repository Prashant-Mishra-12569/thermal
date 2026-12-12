import { z } from 'zod';
import { listHoldingChecks, saveHoldings } from '../db/holdings.js';
import { chargeCredits, takeCredit } from '../db/pulse.js';
import type { Db } from '../db/types.js';
import type { Logger } from '../lib/logger.js';
import { CoinGeckoError, type CoinGeckoService } from '../services/coingecko.js';
import { READ_BACK } from '../services/trades.js';

const MINUTE = 60;
export const HOLDINGS_EVERY_MS = 5 * MINUTE * 1000;
const DUE = 30 * MINUTE;
const SAMPLE_DUE = 180 * MINUTE;
/** An answer older than this is not shown any more. */
export const HOLDING_MAX_AGE = 8 * 60 * MINUTE;

const MOST_PER_RUN = 40;
const CONCURRENCY = 3;
const MAX_FAILURES = 5;
/** One page is one credit, so at most about 45,000 a month, however many people there are. */
const BUDGET = { max: 600, perDay: 1500 };
const PER_PAGE = 100;
/** People with hundreds of tokens exist. The rest of their list is worth next to nothing. */
const MAX_PAGES = 3;

const balancesSchema = z.object({
  data: z.object({
    attributes: z.object({
      total_holdings: z.number(),
      balances: z.array(z.object({ address: z.string(), balance: z.string().nullish() })),
    }),
  }),
});

export interface Holdings {
  /** How much of each token the wallet has. Null when the answer does not say. */
  amounts: Map<string, number | null>;
  /** Calls made, 1 credit each. */
  pages: number;
}

export async function readHoldings(
  coingecko: Pick<CoinGeckoService, 'cg'>,
  wallet: string,
  mints: readonly string[],
): Promise<Holdings> {
  const found = new Map<string, number | null>();
  let seen = 0;
  let pages = 0;
  let total = 0;
  do {
    pages++;
    const { data } = await coingecko.cg({
      path: '/onchain/wallets/{address}/balances',
      params: { address: wallet },
      query: { networks: 'solana', per_page: PER_PAGE, page: pages },
      schema: balancesSchema,
    });
    const { balances, total_holdings } = data.attributes;
    for (const b of balances) found.set(b.address, b.balance == null ? null : Number(b.balance));
    total = total_holdings;
    seen += balances.length;
    if (!balances.length) break;
  } while (pages < MAX_PAGES && seen < total && mints.some((mint) => !found.has(mint)));
  // A token that is not on a complete list is gone. On a longer list than we read, we cannot tell.
  const missing = seen >= total ? 0 : null;
  const amounts = mints.map((mint): [string, number | null] => {
    const amount = found.has(mint) ? found.get(mint)! : missing;
    return [mint, Number.isFinite(amount) ? amount : null];
  });
  return { amounts: new Map(amounts), pages };
}

export interface HoldingsDeps {
  db: Db;
  coingecko: Pick<CoinGeckoService, 'cg'>;
  logger: Logger;
  /** Epoch ms. */
  now?: () => number;
}

/** Looks whether buyers of the shown tokens still have them. Logs counts only. Never throws. */
export function createHoldings({ db, coingecko, logger, now = Date.now }: HoldingsDeps): { run(): Promise<void> } {
  const nowSec = () => Math.floor(now() / 1000);

  async function run() {
    const t = nowSec();
    const queue = await listHoldingChecks(db, {
      since: t - READ_BACK,
      dueSince: t - DUE + MINUTE,
      sampleDueSince: t - SAMPLE_DUE + MINUTE,
      limit: MOST_PER_RUN,
    });
    const count = { due: queue.length, saved: 0, failed: 0 };
    let stop = false;
    const work = async () => {
      while (!stop) {
        const next = queue.shift();
        if (!next) return;
        if (!(await takeCredit(db, 'holding', BUDGET, nowSec()))) {
          stop = true;
          return;
        }
        try {
          const { amounts, pages } = await readHoldings(coingecko, next.wallet, next.mints);
          await chargeCredits(db, 'holding', pages - 1);
          await saveHoldings(db, next.wallet, amounts, nowSec());
          count.saved++;
        } catch (err) {
          if (!(err instanceof CoinGeckoError)) throw err;
          count.failed++;
          if (err.code === 'RATE_LIMITED' || count.failed >= MAX_FAILURES) stop = true;
        }
      }
    };
    const failure = (await Promise.allSettled(Array.from({ length: CONCURRENCY }, work))).find((r) => r.status === 'rejected');
    if (failure) throw failure.reason;
    if (count.due) logger.info('holdings', count);
  }

  return {
    run: async () => {
      try {
        await run();
      } catch (err) {
        // The name only: a message could contain an address.
        logger.warn('holdings failed, trying again at the next run', { code: err instanceof Error ? err.name : 'UNKNOWN' });
      }
    },
  };
}
