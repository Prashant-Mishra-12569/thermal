import { SGT_GROUP_ADDRESS, TOKEN_2022_PROGRAM_ADDRESS } from '@solana-mobile/skr-genesis-token';
import { address, getAddressEncoder, getProgramDerivedAddress } from '@solana/kit';
import { createHolders } from '../../src/services/holders.js';
import { createWallet } from './wallet.js';

const SYSTEM = '11111111111111111111111111111111';
const bytesOf = (a: string) => Buffer.from(getAddressEncoder().encode(address(a)));
const b64 = (b: Uint8Array): [string, string] => [Buffer.from(b).toString('base64'), 'base64'];

/** A mint account as decodeSeekerGenesisTokenMint expects it. */
function mintData(mint: string, group: string): Buffer {
  const data = Buffer.alloc(450);
  data[165] = 1;
  data.writeUInt16LE(18, 166);
  data.writeUInt16LE(64, 168);
  bytesOf(group).copy(data, 202);
  data.writeUInt16LE(23, 234);
  data.writeUInt16LE(72, 236);
  bytesOf(mint).copy(data, 238);
  bytesOf(group).copy(data, 270);
  data.writeBigUInt64LE(7n, 302);
  return data;
}

/** Fake Helius behind the real service. Each scan returns all tokens that were added. */
export function fakeHelius() {
  const tokens: { mint: string; owner: string }[] = [];
  const accounts = new Map<string, { owner: string; data: Buffer }>();
  const lastActive = new Map<string, number>();
  const calls: { method: string; params: any[] }[] = [];
  const state = { fail: (_method: string): number | undefined => undefined, nextKey: null as string | null };

  const fetchFake = async (_url: string, init: RequestInit) => {
    const { method, params } = JSON.parse(init.body as string) as { method: string; params: any[] };
    calls.push({ method, params });
    const status = state.fail(method);
    if (status) return new Response('Too Many Requests', { status });
    const reply = (result: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
    if (method === 'getProgramAccountsV2') {
      const found = tokens.map(({ mint, owner }) => ({
        pubkey: createWallet().address,
        account: { owner: TOKEN_2022_PROGRAM_ADDRESS, data: b64(Buffer.concat([bytesOf(mint), bytesOf(owner)])) },
      }));
      return reply({ accounts: found, paginationKey: state.nextKey });
    }
    if (method === 'getMultipleAccounts') {
      return reply({
        context: { slot: 1 },
        value: (params[0] as string[]).map((key) => {
          const account = accounts.get(key);
          return account ? { owner: account.owner, data: b64(params[1].dataSlice ? Buffer.alloc(0) : account.data) } : null;
        }),
      });
    }
    const at = lastActive.get(params[0]);
    return reply(at === undefined ? [] : [{ signature: 'sig', blockTime: at }]);
  };

  return {
    service: createHolders({
      rpcUrl: 'https://rpc.test/?api-key=not-a-key',
      fetch: fetchFake as unknown as typeof fetch,
      sleep: async () => {},
    }),
    tokens,
    accounts,
    lastActive,
    calls,
    state,
    /** A Seeker owner whose wallet was last active at `activeAt`. */
    addOwner(activeAt: number, over: { wallet?: string; group?: string; program?: string | null } = {}): string {
      const wallet = over.wallet ?? createWallet().address;
      const mint = createWallet().address;
      tokens.push({ mint, owner: wallet });
      accounts.set(mint, { owner: TOKEN_2022_PROGRAM_ADDRESS, data: mintData(mint, over.group ?? SGT_GROUP_ADDRESS) });
      if (over.program !== null) accounts.set(wallet, { owner: over.program ?? SYSTEM, data: Buffer.alloc(0) });
      lastActive.set(wallet, activeAt);
      return wallet;
    },
  };
}

/** An address that only a program can sign for. */
export const offCurveAddress = async (): Promise<string> => {
  const [pda] = await getProgramDerivedAddress({ programAddress: address(SYSTEM), seeds: ['vault'] });
  return pda;
};
