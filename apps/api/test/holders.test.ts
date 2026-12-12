import { describe, expect, it } from 'vitest';
import { createHolders } from '../src/services/holders.js';
import { fakeHelius, offCurveAddress } from './helpers/helius.js';
import { createWallet } from './helpers/wallet.js';

describe('Seeker owners', () => {
  it('returns ordinary wallets that hold a real Seeker token, once each', async () => {
    const helius = fakeHelius();
    const owner = helius.addOwner(1);
    helius.addOwner(1, { wallet: owner });
    helius.addOwner(1, { group: createWallet().address });
    helius.addOwner(1, { wallet: await offCurveAddress() });
    helius.addOwner(1, { program: createWallet().address });
    helius.addOwner(1, { program: null });
    expect(await helius.service.pick()).toEqual([owner]);
  });

  it('starts at a random point each time and reads on from page to page', async () => {
    const helius = fakeHelius();
    helius.addOwner(1);
    helius.state.nextKey = 'next-page';
    await helius.service.pick();
    const keys = () => helius.calls.filter((c) => c.method === 'getProgramAccountsV2').map((c) => c.params[1].paginationKey);
    const first = keys();
    expect(first).toHaveLength(12);
    expect(new Set(first.slice(1))).toEqual(new Set(['next-page']));
    helius.state.nextKey = null;
    await helius.service.pick();
    expect(keys()[12]).not.toBe(first[0]);
  });

  it('asks for single frozen tokens only', async () => {
    const helius = fakeHelius();
    await helius.service.pick();
    expect(helius.calls[0]!.params[1].filters).toEqual([
      { dataSize: 170 },
      { memcmp: { offset: 64, bytes: 'Ahg1opVcGX' } },
      { memcmp: { offset: 108, bytes: '3' } },
    ]);
  });

  it('gives the last activity, or null', async () => {
    const helius = fakeHelius();
    const owner = helius.addOwner(1234);
    expect(await helius.service.lastActive(owner)).toBe(1234);
    expect(await helius.service.lastActive(createWallet().address)).toBeNull();
  });

  it('tries a few times, waiting longer each time, then fails without the key or an address', async () => {
    const waits: number[] = [];
    const wallet = createWallet().address;
    let calls = 0;
    const service = createHolders({
      rpcUrl: 'https://rpc.test/?api-key=not-a-key',
      sleep: async (ms) => void waits.push(ms),
      fetch: (async () => {
        calls++;
        throw new TypeError(`fetch failed: https://rpc.test/?api-key=not-a-key ${wallet}`);
      }) as unknown as typeof fetch,
    });
    const err = await service.lastActive(wallet).catch((e: Error) => e);
    expect(String(err)).toBe('HolderError: Solana RPC failed: getSignaturesForAddress TypeError');
    expect(calls).toBe(4);
    expect(waits.filter((ms) => ms >= 1000)).toEqual([1000, 2000, 4000]);
  });

  it('never makes more than one call per 200 ms, even when asked all at once', async () => {
    const gaps: number[] = [];
    let time = 0;
    const started: number[] = [];
    const service = createHolders({
      rpcUrl: 'https://rpc.test',
      sleep: async (ms) => void (gaps.push(ms), (time += ms)),
      fetch: (async () => {
        started.push(time);
        return new Response(JSON.stringify({ result: [] }));
      }) as unknown as typeof fetch,
    });
    await Promise.all(Array.from({ length: 5 }, () => service.lastActive(createWallet().address)));
    expect(new Set(gaps)).toEqual(new Set([200]));
    expect(started).toHaveLength(5);
  });

  it('holds back all calls after a 429, so people using the app get through', async () => {
    let time = 0;
    let first = true;
    const started: number[] = [];
    const service = createHolders({
      rpcUrl: 'https://rpc.test',
      sleep: async (ms) => void (time += ms),
      fetch: (async () => {
        started.push(time);
        const limited = first;
        first = false;
        return limited ? new Response('', { status: 429 }) : new Response(JSON.stringify({ result: [] }));
      }) as unknown as typeof fetch,
    });
    await service.lastActive(createWallet().address);
    await service.lastActive(createWallet().address);
    expect(started).toHaveLength(3);
    expect(started[1]! - started[0]!).toBeGreaterThanOrEqual(1000);
  });

  it('rejects an answer it does not understand', async () => {
    const service = createHolders({
      rpcUrl: 'https://rpc.test',
      sleep: async () => {},
      fetch: (async () => new Response(JSON.stringify({ error: { message: 'no' } }))) as unknown as typeof fetch,
    });
    await expect(service.pick()).rejects.toThrow('INVALID_RESPONSE');
  });
});
