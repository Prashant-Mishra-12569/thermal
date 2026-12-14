import { address as toAddress, createSolanaRpc, isOffCurveAddress, type Signature } from '@solana/kit';
import { TtlCache } from '../lib/cache.js';
import type { Logger } from '../lib/logger.js';
import type { FundingRecord } from '../db/funding.js';
import type { FunderKind } from './people.js';

const TIMEOUT_MS = 10_000;
/** The most an RPC returns in one page. */
const PAGE = 1000;
/** 5,000 transactions. A wallet with more is old and busy: we stop looking for its first SOL there. */
const MAX_PAGES = 5;
/** The first SOL is in one of the oldest few transactions; others can name the wallet before it has any. */
const OLDEST = 5;
const DAY = 86_400;
/** Exchanges reuse a handful of addresses, so most lookups are answered here. */
const FUNDER_CACHE_MS = 6 * 3600_000;

/** Carries no details: RPC errors may contain the keyed URL. */
export class FundingError extends Error {
  constructor(readonly call: string) {
    super(`Solana RPC failed: ${call}`);
    this.name = 'FundingError';
  }
}

export interface FundingService {
  /** Who sent the wallet its first SOL, and what kind of address that is. Throws FundingError when the RPC fails. */
  find(wallet: string): Promise<FundingRecord>;
}

interface SignatureRow {
  signature: string;
  blockTime: number | bigint | null;
  err: unknown;
}

interface TransactionJson {
  transaction: {
    message: {
      accountKeys: readonly string[];
      header: { numRequiredSignatures: number };
    };
  };
  meta: {
    err: unknown;
    preBalances: readonly (number | bigint)[];
    postBalances: readonly (number | bigint)[];
    loadedAddresses?: { writable: readonly string[]; readonly: readonly string[] } | null;
  } | null;
}

/**
 * The address that paid the most into this wallet when its balance went from nothing to something, preferring
 * one that signed. Null when this transaction did not fund it.
 */
export function funderIn(tx: TransactionJson, wallet: string): string | null {
  const meta = tx.meta;
  if (!meta || meta.err) return null;
  const { accountKeys, header } = tx.transaction.message;
  const keys = [...accountKeys, ...(meta.loadedAddresses?.writable ?? []), ...(meta.loadedAddresses?.readonly ?? [])];
  const at = keys.indexOf(wallet);
  if (at < 0 || BigInt(meta.preBalances[at] ?? 0) !== 0n || BigInt(meta.postBalances[at] ?? 0) <= 0n) return null;

  let best: { key: string; signer: boolean; paid: bigint } | null = null;
  keys.forEach((key, i) => {
    if (i === at) return;
    const paid = BigInt(meta.preBalances[i] ?? 0) - BigInt(meta.postBalances[i] ?? 0);
    if (paid <= 0n) return;
    const signer = i < header.numRequiredSignatures;
    if (!best || (signer && !best.signer) || (signer === best.signer && paid > best.paid)) best = { key, signer, paid };
  });
  return (best as { key: string } | null)?.key ?? null;
}

/**
 * - fewer than 1,000 transactions ever: a personal wallet.
 * - 1,000 or more within the last 24 hours: an exchange, or a service like one.
 * - a program account, or a busy wallet that is quiet now: unclear.
 */
export function kindOf(funder: string, latest: readonly SignatureRow[], nowSec: number): FunderKind {
  if (isOffCurveAddress(toAddress(funder))) return 'unclear';
  if (latest.length < PAGE) return 'personal';
  const oldest = latest[latest.length - 1]?.blockTime;
  return oldest != null && Number(oldest) >= nowSec - DAY ? 'exchange' : 'unclear';
}

export interface FundingOptions {
  rpcUrl: string | undefined;
  logger: Logger;
  /** Epoch ms. */
  now?: () => number;
  timeoutMs?: number;
}

export function createFunding({ rpcUrl, logger, now = Date.now, timeoutMs = TIMEOUT_MS }: FundingOptions): FundingService {
  const rpc = rpcUrl ? createSolanaRpc(rpcUrl) : undefined;
  const kinds = new TtlCache<FunderKind>({ maxEntries: 5000, now });

  async function ask<T>(call: string, run: (r: NonNullable<typeof rpc>, abortSignal: AbortSignal) => Promise<T>): Promise<T> {
    try {
      if (!rpc) throw new Error('HELIUS_RPC_URL is not set');
      return await run(rpc, AbortSignal.timeout(timeoutMs));
    } catch (err) {
      logger.warn('solana rpc failed', { call, name: err instanceof Error ? err.name : 'unknown' });
      throw new FundingError(call);
    }
  }

  const signatures = (address: string, before?: string) =>
    ask('getSignaturesForAddress', async (r, abortSignal) =>
      (await r
        .getSignaturesForAddress(toAddress(address), {
          limit: PAGE,
          commitment: 'confirmed',
          ...(before ? { before: before as Signature } : {}),
        })
        .send({ abortSignal })) as unknown as SignatureRow[],
    );

  const transaction = (signature: string) =>
    ask('getTransaction', async (r, abortSignal) =>
      (await r
        .getTransaction(signature as Signature, { commitment: 'confirmed', encoding: 'json', maxSupportedTransactionVersion: 0 })
        .send({ abortSignal })) as unknown as TransactionJson | null,
    );

  async function kind(funder: string): Promise<FunderKind> {
    const known = kinds.get(funder);
    if (known) return known;
    const k = isOffCurveAddress(toAddress(funder)) ? 'unclear' : kindOf(funder, await signatures(funder), Math.floor(now() / 1000));
    kinds.set(funder, k, FUNDER_CACHE_MS);
    return k;
  }

  return {
    async find(wallet) {
      // Newest first, so the last page ends with the oldest.
      let oldest: SignatureRow[] = [];
      for (let page = 0; ; page++) {
        if (page === MAX_PAGES) return { funder: null, kind: 'unknown' };
        const rows = await signatures(wallet, oldest[oldest.length - 1]?.signature);
        if (page === 0 && rows.length === 0) return { funder: null, kind: null };
        oldest = rows.length ? rows : oldest;
        if (rows.length < PAGE) break;
      }
      const candidates = oldest.filter((s) => s.err == null).slice(-OLDEST).reverse();
      for (const { signature } of candidates) {
        const tx = await transaction(signature);
        const funder = tx && funderIn(tx, wallet);
        if (funder) return { funder, kind: await kind(funder) };
      }
      return { funder: null, kind: 'unknown' };
    },
  };
}
