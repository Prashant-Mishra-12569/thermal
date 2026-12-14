import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { getProgramDerivedAddress, address } from '@solana/kit';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { createFundingJob } from '../src/jobs/funding.js';
import { createFunding, FundingError, type FundingService } from '../src/services/funding.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { clearAll, seedUser } from './helpers/seed.js';
import { createWallet } from './helpers/wallet.js';

const NOW = Date.parse('2026-12-14T10:00:00Z');
const nowSec = Math.floor(NOW / 1000);
const sig = (n: number) => `${'5'.repeat(80)}${n}`.slice(0, 87);
const sigs = (count: number, newest: number, step = 1) =>
  Array.from({ length: count }, (_, i) => ({ signature: sig(i), blockTime: newest - i * step, err: null, slot: 1, memo: null, confirmationStatus: 'finalized' }));
/** A transfer of the first SOL: `from` pays, `to` goes from 0 to something. */
const transfer = (from: string, to: string, extra: string[] = []) => ({
  slot: 1,
  blockTime: nowSec - 1000,
  meta: { err: null, fee: 5000, preBalances: [5e9, 0, ...extra.map(() => 1)], postBalances: [4e9, 1e9, ...extra.map(() => 1)] },
  transaction: { signatures: [sig(0)], message: { accountKeys: [from, to, ...extra], header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 1 }, instructions: [], recentBlockhash: '1'.repeat(32) } },
});

describe('funding service', () => {
  let server: Server;
  let rpcUrl: string;
  let replies: Record<string, (params: any[]) => unknown>;
  let calls: { method: string; params: any[] }[];
  let log: ReturnType<typeof captureLogger>;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const { id, method, params } = JSON.parse(body);
        calls.push({ method, params });
        const reply = replies[method];
        res.writeHead(reply ? 200 : 500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id, result: reply?.(params) }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    rpcUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/?api-key=rpc-key-value`;
  });
  afterAll(() => void server.close());
  beforeEach(() => {
    replies = {};
    calls = [];
    log = captureLogger();
  });
  const make = () => createFunding({ rpcUrl, logger: log.logger, now: () => NOW });

  it('finds a personal funder', async () => {
    const [wallet, friend] = [createWallet().address, createWallet().address];
    replies.getSignaturesForAddress = ([a]) => (a === wallet ? sigs(3, nowSec - 100) : sigs(40, nowSec - 100, 3600));
    replies.getTransaction = () => transfer(friend, wallet);
    expect(await make().find(wallet)).toEqual({ funder: friend, kind: 'personal' });
    // The oldest transaction is read first.
    expect(calls.find((c) => c.method === 'getTransaction')!.params[0]).toBe(sig(2));
  });

  it('calls a funder with 1,000 transactions in the last day an exchange, and remembers it', async () => {
    const exchange = createWallet().address;
    const funding = make();
    replies.getSignaturesForAddress = ([a]) => (a === exchange ? sigs(1000, nowSec - 5, 10) : sigs(2, nowSec - 100));
    for (const wallet of [createWallet().address, createWallet().address]) {
      replies.getTransaction = () => transfer(exchange, wallet);
      expect(await funding.find(wallet)).toEqual({ funder: exchange, kind: 'exchange' });
    }
    expect(calls.filter((c) => c.method === 'getSignaturesForAddress' && c.params[0] === exchange)).toHaveLength(1);
  });

  it('calls a busy funder that is quiet now, or a program account, unclear', async () => {
    const [wallet, old] = [createWallet().address, createWallet().address];
    replies.getSignaturesForAddress = ([a]) => (a === old ? sigs(1000, nowSec - 5, 3600) : sigs(1, nowSec - 100));
    replies.getTransaction = () => transfer(old, wallet);
    expect(await make().find(wallet)).toEqual({ funder: old, kind: 'unclear' });

    const [pda] = await getProgramDerivedAddress({ programAddress: address('11111111111111111111111111111111'), seeds: ['thermal'] });
    replies.getTransaction = () => transfer(pda, wallet);
    expect(await make().find(wallet)).toEqual({ funder: pda, kind: 'unclear' });
  });

  it('prefers a signer that paid, and skips transactions that did not fund the wallet', async () => {
    const [wallet, signer, other] = [createWallet().address, createWallet().address, createWallet().address];
    replies.getSignaturesForAddress = ([a]) => (a === wallet ? sigs(2, nowSec - 100) : sigs(5, nowSec - 100));
    let n = 0;
    replies.getTransaction = () => {
      // The oldest only names the wallet; the next funds it, with a bigger payment from a non-signer.
      if (n++ === 0) return { ...transfer(signer, wallet), meta: { err: null, preBalances: [5e9, 0], postBalances: [4e9, 0] } };
      const tx = transfer(signer, wallet, [other]);
      tx.meta.preBalances = [5e9, 0, 9e9];
      tx.meta.postBalances = [4.9e9, 1e9, 8e9];
      return tx;
    };
    expect(await make().find(wallet)).toEqual({ funder: signer, kind: 'personal' });
  });

  it('says so when a wallet has nothing yet, or too much history', async () => {
    replies.getSignaturesForAddress = () => [];
    expect(await make().find(createWallet().address)).toEqual({ funder: null, kind: null });
    replies.getSignaturesForAddress = () => sigs(1000, nowSec);
    expect(await make().find(createWallet().address)).toEqual({ funder: null, kind: 'unknown' });
    expect(calls.filter((c) => c.method === 'getSignaturesForAddress')).toHaveLength(6);
  });

  it('fails without the URL in the logs', async () => {
    await expect(make().find(createWallet().address)).rejects.toBeInstanceOf(FundingError);
    expect(log.text()).toContain('solana rpc failed');
    expect(log.text()).not.toContain('rpc-key-value');
    await expect(createFunding({ rpcUrl: undefined, logger: log.logger }).find(createWallet().address)).rejects.toBeInstanceOf(
      FundingError,
    );
  });
});

describe('funding job', () => {
  let db: Db;
  beforeAll(async () => {
    ({ db } = await createTestDb());
    await migrate(db);
  });
  afterAll(() => db.close());
  beforeEach(() => clearAll(db));

  const row = async (wallet: string) =>
    (await db.query<{ funder: string | null; funder_kind: string | null; funding_checked_at: string | number | null }>(
      'SELECT funder, funder_kind, funding_checked_at FROM users WHERE wallet = $1',
      [wallet],
    ))[0]!;

  it('checks recent wallets once, retries empty ones after an hour, and survives failures', async () => {
    const exchange = createWallet().address;
    const [found, empty, broken] = (await Promise.all([1, 2, 3].map(() => seedUser(db, { seenAt: nowSec - 60 })))) as [string, string, string];
    const old = await seedUser(db, { seenAt: nowSec - 8 * 86_400 });
    const asked: string[] = [];
    const funding: FundingService = {
      async find(w) {
        asked.push(w);
        if (w === broken) throw new Error('rpc down');
        return w === empty ? { funder: null, kind: null } : { funder: exchange, kind: 'exchange' };
      },
    };
    let clock = NOW;
    const log = captureLogger();
    const job = createFundingJob({ db, funding, logger: log.logger, now: () => clock });
    await job.run();
    expect(asked.sort()).toEqual([found, empty, broken].sort());
    expect(await row(found)).toMatchObject({ funder: exchange, funder_kind: 'exchange' });
    expect(await row(empty)).toMatchObject({ funder: null, funder_kind: null });
    expect((await row(empty)).funding_checked_at).not.toBeNull();
    expect(await row(broken)).toMatchObject({ funding_checked_at: null });
    expect((await row(old)).funding_checked_at).toBeNull();

    asked.length = 0;
    await job.run();
    expect(asked).toEqual([broken]);
    clock += 3601_000;
    asked.length = 0;
    await job.run();
    expect(asked.sort()).toEqual([empty, broken].sort());
    // A found funder never changes.
    asked.length = 0;
    await job.check(found);
    expect(asked).toEqual([]);
  });

  it('checks a wallet right after sign-in, and never throws', async () => {
    const wallet = await seedUser(db, { seenAt: nowSec - 60 });
    const job = createFundingJob({
      db,
      funding: { find: async () => ({ funder: wallet, kind: 'personal' }) },
      logger: captureLogger().logger,
      now: () => NOW,
    });
    await job.check(wallet);
    expect(await row(wallet)).toMatchObject({ funder: wallet, funder_kind: 'personal' });
    const failing = createFundingJob({ db, funding: { find: () => Promise.reject(new Error('x')) }, logger: captureLogger().logger });
    await expect(failing.check(await seedUser(db, { seenAt: nowSec }))).resolves.toBeUndefined();
  });
});
