import { address as toAddress, createSolanaRpc, isOffCurveAddress, type Signature } from '@solana/kit';
import { NATIVE_SOL_ADDRESS, SKR_MINT, USDC_MINT, type TokenPowers } from '@thermal/shared';
import { TtlCache } from '../lib/cache.js';
import type { Logger } from '../lib/logger.js';

const TIMEOUT_MS = 8_000;
const MINT_CACHE_MS = 60 * 60_000;
/** Every call here only reads, so asking again is safe. Short pauses get past a busy second. */
const RETRY_AFTER_MS = [250, 750];

export interface MintInfo {
  decimals: number;
  /** Null when no one can create more. */
  mintAuthority: string | null;
  /** Null when no one can freeze accounts. */
  freezeAuthority: string | null;
  powers: TokenPowers;
}

/** `vault` is any account run by a program: staking, locked supply, a shared team wallet. */
export type HolderKind = 'wallet' | 'vault' | 'pool';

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
  /** In the order given. Throws ChainError when the RPC fails. */
  getHolderKinds(addresses: readonly string[]): Promise<HolderKind[]>;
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

const SYSTEM_PROGRAM = NATIVE_SOL_ADDRESS;
const EXCHANGE_PROGRAMS = new Set([
  'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA', // PumpSwap
  'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', // Meteora DLMM
  'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG', // Meteora DAMM v2
  'Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB', // Meteora pools
  'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', // Orca
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', // Raydium AMM
  'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', // Raydium CLMM
  'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', // Raydium CPMM
]);

type Extension = { extension: string; state?: Record<string, any> };

/** Plain SPL tokens have no extensions, so none of these powers. */
export function powersOf(extensions: readonly Extension[] = []): TokenPowers {
  const state = (name: string) => extensions.find((e) => e.extension === name)?.state;
  const has = (name: string) => extensions.some((e) => e.extension === name);
  const fee = state('transferFeeConfig');
  // A raised fee takes effect after a delay, so the higher one counts.
  const basisPoints = [fee?.olderTransferFee, fee?.newerTransferFee].map((f) => Number(f?.transferFeeBasisPoints ?? 0));
  return {
    untradeable: has('nonTransferable') || state('defaultAccountState')?.accountState === 'frozen',
    canTakeBack: Boolean(state('permanentDelegate')?.delegate),
    transferHook: Boolean(state('transferHook')?.programId),
    transferFeePct: Math.max(0, ...basisPoints) / 100,
  };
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
    // One limit for all tries together, so a retry never makes the app wait longer.
    const abortSignal = AbortSignal.timeout(timeoutMs);
    for (let tries = 0; ; tries++) {
      try {
        if (!rpc) throw new Error('HELIUS_RPC_URL is not set');
        return await run(rpc, { abortSignal });
      } catch (err) {
        const pause = RETRY_AFTER_MS[tries];
        if (rpc && pause !== undefined && !abortSignal.aborted) {
          await new Promise((resolve) => setTimeout(resolve, pause));
          continue;
        }
        logger.warn('solana rpc failed', { call, name: err instanceof Error ? err.name : 'unknown' });
        throw new ChainError(call);
      }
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
        const m = parsed.info as {
          decimals: number;
          mintAuthority?: string | null;
          freezeAuthority?: string | null;
          extensions?: Extension[];
        };
        return {
          decimals: Number(m.decimals),
          mintAuthority: m.mintAuthority ?? null,
          freezeAuthority: m.freezeAuthority ?? null,
          powers: powersOf(m.extensions),
        };
      });
      if (info) mints.set(mint, info, MINT_CACHE_MS);
      return info;
    },

    async getHolderKinds(addresses) {
      const keys = addresses.map((a) => toAddress(a));
      const accounts = await ask('getMultipleAccounts', async (r, options) => {
        const { value } = await r
          .getMultipleAccounts(keys, { commitment: 'confirmed', encoding: 'base64', dataSlice: { offset: 0, length: 0 } })
          .send(options);
        return value;
      });
      return keys.map((key, i) => {
        const program: string = accounts[i]?.owner ?? SYSTEM_PROGRAM;
        if (EXCHANGE_PROGRAMS.has(program)) return 'pool';
        // Only programs can sign for an address that is off the curve.
        return program !== SYSTEM_PROGRAM || isOffCurveAddress(key) ? 'vault' : 'wallet';
      });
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
