import { randomBytes } from 'node:crypto';
import { decodeSeekerGenesisTokenMint, TOKEN_2022_PROGRAM_ADDRESS } from '@solana-mobile/skr-genesis-token';
import { getAddressDecoder, getBase58Decoder, isOffCurveAddress, type Address } from '@solana/kit';
import { NATIVE_SOL_ADDRESS } from '@thermal/shared';
import { z } from 'zod';

const TIMEOUT_MS = 8_000;
/**
 * Our Helius plan starts refusing calls between 7 and 9 a second, and sign-ins and buys use the same
 * plan. At most 5 a second here leaves them room.
 */
const GAP_MS = 200;
const ATTEMPTS = 4;

const SYSTEM_PROGRAM = NATIVE_SOL_ADDRESS;
/**
 * A Seeker Genesis Token can never leave its wallet (the account is frozen), and the account has one
 * extension. There are other tokens like it, so each mint is decoded as well.
 */
const ACCOUNT_SIZE = 170;
const base58 = (bytes: number[]) => getBase58Decoder().decode(new Uint8Array(bytes));
const FILTERS = [
  { dataSize: ACCOUNT_SIZE },
  { memcmp: { offset: 64, bytes: base58([1, 0, 0, 0, 0, 0, 0, 0]) } }, // amount: 1
  { memcmp: { offset: 108, bytes: base58([2]) } }, // state: frozen
];
/** getMultipleAccounts takes at most 100. */
const BATCH = 100;
/** About 13 tokens match on a page, so this is normally enough for one batch. */
const MAX_PAGES = 12;

const account = z.object({ owner: z.string(), data: z.tuple([z.string(), z.string()]) });
const accountsPage = z.object({
  accounts: z.array(z.object({ account: z.object({ data: z.tuple([z.string(), z.string()]) }) })),
  paginationKey: z.string().nullish(),
});
const accountList = z.object({ value: z.array(account.nullable()) });
const signatureList = z.array(z.object({ blockTime: z.number().nullish() }));

/** Carries no details: RPC errors may contain the keyed URL or an address. */
export class HolderError extends Error {
  constructor(readonly code: string) {
    super(`Solana RPC failed: ${code}`);
    this.name = 'HolderError';
  }
}

export interface HolderService {
  /**
   * Up to about 60 wallets of Seeker owners, picked at random. Can be empty.
   *
   * Token accounts are stored in the order of their address, which is a hash, so reading on from a random
   * point gives a fair pick of all owners. Listing every owner would take over 16,000 calls.
   */
  pick(): Promise<string[]>;
  /** Unix seconds of the last transaction that touched the wallet. Null for none, or when unknown. */
  lastActive(wallet: string): Promise<number | null>;
}

export interface HolderOptions {
  rpcUrl: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** 32 bytes: where to start reading. */
  random?: () => Uint8Array;
}

export function createHolders(options: HolderOptions): HolderService {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const random = options.random ?? (() => randomBytes(32));
  const decoder = getAddressDecoder();
  const bytes = (data: readonly [string, string]) => new Uint8Array(Buffer.from(data[0], 'base64'));

  // One queue for all calls.
  let queue = Promise.resolve();
  const wait = (ms: number) => void (queue = queue.then(() => sleep(ms)));
  const turn = () => {
    const mine = queue;
    wait(GAP_MS);
    return mine;
  };

  async function rpc<T extends z.ZodType>(method: string, params: unknown[], schema: T): Promise<z.output<T>> {
    for (let attempt = 1; ; attempt++) {
      await turn();
      let code: string;
      try {
        const res = await doFetch(options.rpcUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          // The key is part of the URL.
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.ok) {
          const parsed = schema.safeParse(((await res.json()) as { result?: unknown } | null)?.result);
          if (parsed.success) return parsed.data;
          code = 'INVALID_RESPONSE';
        } else code = `HTTP_${res.status}`;
      } catch (err) {
        code = err instanceof Error ? err.name : 'UNKNOWN';
      }
      if (attempt >= ATTEMPTS) throw new HolderError(`${method} ${code}`);
      const pause = 1000 * 2 ** (attempt - 1);
      // Over the limit: everything here holds back. Otherwise only this call waits.
      if (code === 'HTTP_429') wait(pause);
      else await sleep(pause);
    }
  }

  const getAccounts = async (addresses: readonly string[], slice?: { offset: number; length: number }) => {
    if (!addresses.length) return [];
    const config = { commitment: 'confirmed', encoding: 'base64', ...(slice ? { dataSlice: slice } : {}) };
    return (await rpc('getMultipleAccounts', [addresses, config], accountList)).value;
  };

  return {
    async pick() {
      const tokens: { mint: Address; owner: Address }[] = [];
      let key: string | null | undefined = decoder.decode(random());
      for (let page = 0; page < MAX_PAGES && key && tokens.length < BATCH; page++) {
        const config = {
          encoding: 'base64',
          limit: 10_000,
          filters: FILTERS,
          // Mint and owner.
          dataSlice: { offset: 0, length: 64 },
          paginationKey: key,
        };
        const result: z.output<typeof accountsPage> = await rpc('getProgramAccountsV2', [TOKEN_2022_PROGRAM_ADDRESS, config], accountsPage);
        for (const { account: a } of result.accounts) {
          const data = bytes(a.data);
          if (data.length === 64) tokens.push({ mint: decoder.decode(data.slice(0, 32)), owner: decoder.decode(data.slice(32)) });
        }
        key = result.paginationKey;
      }
      const batch = tokens.slice(0, BATCH);
      const mints = await getAccounts(batch.map((t) => t.mint));
      const owners = batch.flatMap(({ owner }, i) => {
        const mint = mints[i];
        const isSeeker = mint?.owner === TOKEN_2022_PROGRAM_ADDRESS && decodeSeekerGenesisTokenMint(bytes(mint.data)) !== null;
        // Only programs can sign for an address that is off the curve.
        return isSeeker && !isOffCurveAddress(owner) ? [owner as string] : [];
      });
      const distinct = [...new Set(owners)];
      // No account means it never held SOL, so it cannot trade.
      const accounts = await getAccounts(distinct, { offset: 0, length: 0 });
      return distinct.filter((_, i) => accounts[i]?.owner === SYSTEM_PROGRAM);
    },

    async lastActive(wallet) {
      const [last] = await rpc('getSignaturesForAddress', [wallet, { limit: 1 }], signatureList);
      return last?.blockTime ?? null;
    },
  };
}
