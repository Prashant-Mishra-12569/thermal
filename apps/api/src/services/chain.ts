import * as kit from '@solana/kit';
import {
  address as toAddress,
  createSolanaRpc,
  fetchAddressesForLookupTables,
  isOffCurveAddress,
  isSolanaError,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  type AddressesByLookupTableAddress,
  type Base64EncodedWireTransaction,
  type Blockhash,
  type Signature,
} from '@solana/kit';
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

/**
 * `refused`: the network checked it first and turned it down, so it was not sent and cannot land.
 * `unknown`: it may have been sent.
 */
export type SendState = 'sent' | 'refused' | 'unknown';

export interface ChainService {
  /** Null when the address is not a token. Throws ChainError when the RPC fails. */
  getMint(mint: string): Promise<MintInfo | null>;
  /** In the order given. Throws ChainError when the RPC fails. */
  getHolderKinds(addresses: readonly string[]): Promise<HolderKind[]>;
  /** Never throws. */
  getBalances(wallet: string): Promise<Balances>;
  /** Reads only. Throws ChainError when the RPC fails. */
  /**
   * With the blockhash the transaction depends on, `expired` is told by the network itself: once that
   * blockhash is no longer valid, a transaction that has not landed never can. Throws ChainError when the RPC fails.
   */
  getLanding(signature: string, blockhash: string | null): Promise<LandingState>;
  /** The addresses in each lookup table. Throws ChainError when the RPC fails. */
  getLookupTables(addresses: readonly string[]): Promise<AddressesByLookupTableAddress>;
  /**
   * Sends a signed transaction once. With `check`, the network simulates it first and refuses one that would
   * fail. Never throws. Sending the same transaction again is safe: it can land only once.
   */
  sendTransaction(wire: string, options: { check: boolean }): Promise<SendState>;
  /**
   * Why a transaction that landed failed, in one short line from its own program logs, such as
   * "Jupiter failed: custom program error: 0x1771". Null when it can't be read. Never throws.
   */
  getFailure(signature: string): Promise<string | null>;
}

/** Programs a failed buy can stop in, named so a log line says who stopped it. */
const PROGRAM_NAMES: Record<string, string> = {
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'Jupiter',
  L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95: 'Phantom Lighthouse',
  ComputeBudget111111111111111111111111111111: 'Compute budget',
  '11111111111111111111111111111111': 'System',
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: 'Token',
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: 'Token 2022',
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: 'Token account',
};

/** Error codes by number, to name a transaction error such as BLOCKHASH_NOT_FOUND without its long message. */
const ERROR_NAMES = new Map(
  Object.entries(kit)
    .filter(([key, value]) => key.startsWith('SOLANA_ERROR__TRANSACTION_ERROR__') && typeof value === 'number')
    .map(([key, value]) => [value as number, key.slice('SOLANA_ERROR__TRANSACTION_ERROR__'.length)]),
);

/** A short name for the error that a network check gave, with its details when it has any. */
export function errorName(cause: unknown): string | null {
  if (!isSolanaError(cause)) return null;
  const { __code, ...details } = cause.context as { __code: number } & Record<string, unknown>;
  const name = ERROR_NAMES.get(__code) ?? `error ${__code}`;
  const extra = Object.keys(details).length ? ` ${JSON.stringify(details, (_, v) => (typeof v === 'bigint' ? v.toString() : v))}` : '';
  return `${name}${extra}`;
}

/** The log line that says which program failed and how, with the program named. */
export function failureLine(logs: readonly string[] | null | undefined, err: unknown): string | null {
  const line = [...(logs ?? [])].reverse().find((l) => / failed: /.test(l));
  const text = line
    ? line.replace(/^Program (\w+) failed: /, (_, id: string) => `${PROGRAM_NAMES[id] ?? id} failed: `)
    : err
      ? typeof err === 'string' ? err : JSON.stringify(err, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      : null;
  return text ? text.slice(0, 200) : null;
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

    async getLanding(signature, blockhash) {
      // Blockhash first: if it is no longer valid and the transaction is still missing, it can never land.
      // 'confirmed' is safe here: a transaction sent with this blockhash passed the same check at the same level.
      const valid =
        blockhash === null
          ? true
          : await ask('isBlockhashValid', async (r, options) => {
              const { value } = await r.isBlockhashValid(blockhash as Blockhash, { commitment: 'confirmed' }).send(options);
              return value;
            });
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
      return valid ? 'pending' : 'expired';
    },

    async getLookupTables(addresses) {
      if (addresses.length === 0) return {};
      return ask('getMultipleAccounts', (r, options) =>
        fetchAddressesForLookupTables(
          addresses.map((a) => toAddress(a)),
          r,
          { commitment: 'confirmed', ...options },
        ),
      );
    },

    async sendTransaction(wire, { check }) {
      if (!rpc) return 'unknown';
      try {
        await rpc
          .sendTransaction(wire as Base64EncodedWireTransaction, {
            encoding: 'base64',
            skipPreflight: !check,
            preflightCommitment: 'confirmed',
            maxRetries: 0n,
          })
          .send({ abortSignal: AbortSignal.timeout(timeoutMs) });
        return 'sent';
      } catch (err) {
        // Only a failed check proves that it was not sent. A timeout or a lost answer proves nothing.
        const refused = isSolanaError(err, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE);
        // The network's own check says why, in its program logs. The line keeps it, for exports without fields.
        const reason = refused ? failureLine(err.context.logs, errorName(err.cause)) : null;
        logger.warn(`solana send failed: ${refused ? 'refused' : 'not known'}${reason ? ` (${reason})` : ''}`, {
          refused,
          name: err instanceof Error ? err.name : 'unknown',
          reason,
        });
        return refused ? 'refused' : 'unknown';
      }
    },

    async getFailure(signature) {
      try {
        const tx = await ask('getTransaction', (r, options) =>
          r
            .getTransaction(signature as Signature, { commitment: 'confirmed', encoding: 'json', maxSupportedTransactionVersion: 0 })
            .send(options),
        );
        return tx ? failureLine(tx.meta?.logMessages, tx.meta?.err) : null;
      } catch {
        return null;
      }
    },
  };
}
