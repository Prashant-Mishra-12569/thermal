import { address as toAddress, createSolanaRpc, type Signature } from '@solana/kit';
import { SKR_MINT, USDC_MINT } from '@thermal/shared';
import { TtlCache } from '../lib/cache.js';
import type { Logger } from '../lib/logger.js';

const TIMEOUT_MS = 8_000;
const MINT_CACHE_MS = 60 * 60_000;

export interface MintInfo {
  decimals: number;
  /** Null when no one can create more. */
  mintAuthority: string | null;
  /** Null when no one can freeze accounts. */
  freezeAuthority: string | null;
}

/** Base units. Null when that balance could not be read. */
export interface Balances {
  sol: bigint | null;
  usdc: bigint | null;
  skr: bigint | null;
}

/** `expired` is certain: the transaction did not land and no longer can. */
export type LandingState = 'success' | 'failed' | 'expired' | 'pending';

export interface ChainService {
  /** Null when the address is not a token. Throws ChainError when the RPC fails. */
  getMint(mint: string): Promise<MintInfo | null>;
  /** Never throws. */
  getBalances(wallet: string): Promise<Balances>;
  /** Reads only. Throws ChainError when the RPC fails. */
  getLanding(signature: string, lastValidBlockHeight: bigint | null): Promise<LandingState>;
}

/** Carries no details: RPC errors may contain the keyed URL. */
export class ChainError extends Error {
  constructor(readonly call: string) {
    super(`Solana RPC failed: ${call}`);
    this.name = 'ChainError';
  }
}

export interface ChainOptions {
  rpcUrl: string | undefined;
  logger: Logger;
  now?: () => number;
  timeoutMs?: number;
}

export function createChain({ rpcUrl, logger, now, timeoutMs = TIMEOUT_MS }: ChainOptions): ChainService {
  const mints = new TtlCache<MintInfo>({ maxEntries: 5000, ...(now ? { now } : {}) });
  const rpc = rpcUrl ? createSolanaRpc(rpcUrl) : undefined;
  type Rpc = NonNullable<typeof rpc>;

  async function ask<T>(call: string, run: (rpc: Rpc, options: { abortSignal: AbortSignal }) => Promise<T>): Promise<T> {
    try {
      if (!rpc) throw new Error('HELIUS_RPC_URL is not set');
      return await run(rpc, { abortSignal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      logger.warn('solana rpc failed', { call, name: err instanceof Error ? err.name : 'unknown' });
      throw new ChainError(call);
    }
  }

  const tokenBalance = (wallet: string, mint: string) =>
    ask('getTokenAccountsByOwner', async (r, options) => {
      const { value } = await r
        .getTokenAccountsByOwner(
          toAddress(wallet),
          { mint: toAddress(mint) },
          { commitment: 'confirmed', encoding: 'jsonParsed' },
        )
        .send(options);
      return value.reduce((sum, { account }) => sum + BigInt(account.data.parsed.info.tokenAmount.amount), 0n);
    });

  return {
    async getMint(mint) {
      const known = mints.get(mint);
      if (known) return known;
      const info = await ask('getAccountInfo', async (r, options): Promise<MintInfo | null> => {
        const { value } = await r
          .getAccountInfo(toAddress(mint), { commitment: 'confirmed', encoding: 'jsonParsed' })
          .send(options);
        if (!value || Array.isArray(value.data) || !('parsed' in value.data)) return null;
        const { program, parsed } = value.data as { program: string; parsed: { type?: string; info?: unknown } };
        if ((program !== 'spl-token' && program !== 'spl-token-2022') || parsed.type !== 'mint') return null;
        const m = parsed.info as { decimals: number; mintAuthority?: string | null; freezeAuthority?: string | null };
        return {
          decimals: Number(m.decimals),
          mintAuthority: m.mintAuthority ?? null,
          freezeAuthority: m.freezeAuthority ?? null,
        };
      });
      if (info) mints.set(mint, info, MINT_CACHE_MS);
      return info;
    },

    async getBalances(wallet) {
      const orNull = (p: Promise<bigint>) => p.catch(() => null);
      const [sol, usdc, skr] = await Promise.all([
        orNull(
          ask('getBalance', async (r, options) => {
            const { value } = await r.getBalance(toAddress(wallet), { commitment: 'confirmed' }).send(options);
            return BigInt(value);
          }),
        ),
        orNull(tokenBalance(wallet, USDC_MINT)),
        orNull(tokenBalance(wallet, SKR_MINT)),
      ]);
      return { sol, usdc, skr };
    },

    async getLanding(signature, lastValidBlockHeight) {
      // Height first: if the transaction is missing after its last valid block, it can never land.
      const height =
        lastValidBlockHeight === null
          ? null
          : await ask('getBlockHeight', (r, options) => r.getBlockHeight({ commitment: 'finalized' }).send(options));
      const status = await ask('getSignatureStatuses', async (r, options) => {
        const { value } = await r
          .getSignatureStatuses([signature as Signature], { searchTransactionHistory: true })
          .send(options);
        return value[0] ?? null;
      });
      if (status) {
        const settled = status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized';
        return !settled ? 'pending' : status.err ? 'failed' : 'success';
      }
      return height !== null && lastValidBlockHeight !== null && height > lastValidBlockHeight ? 'expired' : 'pending';
    },
  };
}
