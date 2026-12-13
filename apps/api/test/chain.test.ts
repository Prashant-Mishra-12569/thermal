import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SKR_MINT, USDC_MINT } from '@thermal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ceilUnits, fromBaseUnits } from '../src/lib/amount.js';
import { createChain, failureLine, powersOf } from '../src/services/chain.js';
import { SIGNATURE } from './helpers/jupiter.js';
import { captureLogger } from './helpers/log.js';
import { createWallet } from './helpers/wallet.js';

/** Runs the real RPC client against a local JSON-RPC server. */
describe('chain service', () => {
  const wallet = createWallet().address;
  let server: Server;
  let rpcUrl: string;
  let replies: Record<string, (params: any[]) => unknown>;
  let methods: string[];
  let log: ReturnType<typeof captureLogger>;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const { id, method, params } = JSON.parse(body);
        methods.push(method);
        const reply = replies[method];
        res.writeHead(reply ? 200 : 500, { 'content-type': 'application/json' });
        const result = reply?.(params) as { rpcError?: unknown } | undefined;
        res.end(JSON.stringify(result?.rpcError ? { jsonrpc: '2.0', id, error: result.rpcError } : { jsonrpc: '2.0', id, result }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    rpcUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/?api-key=rpc-key-value`;
  });
  afterAll(() => void server.close());
  beforeEach(() => {
    replies = {};
    methods = [];
    log = captureLogger();
  });
  const make = () => createChain({ rpcUrl, logger: log.logger });
  const value = (v: unknown) => ({ context: { slot: 1 }, value: v });
  const account = (program: string, type: string, info: unknown) =>
    value({ data: { program, parsed: { type, info }, space: 82 }, executable: false, lamports: 1, owner: wallet, space: 82 });

  it('reads a token and remembers it', async () => {
    const chain = make();
    replies.getAccountInfo = () => account('spl-token-2022', 'mint', { decimals: 5, mintAuthority: wallet, freezeAuthority: null });
    const expected = { decimals: 5, mintAuthority: wallet, freezeAuthority: null, powers: powersOf() };
    expect(await chain.getMint(USDC_MINT)).toEqual(expected);
    expect(await chain.getMint(USDC_MINT)).toEqual(expected);
    expect(methods).toHaveLength(1);
  });

  it('reads what a token allows', async () => {
    const extensions = [
      { extension: 'permanentDelegate', state: { delegate: wallet } },
      { extension: 'transferHook', state: { authority: wallet, programId: null } },
      { extension: 'defaultAccountState', state: { accountState: 'initialized' } },
      {
        extension: 'transferFeeConfig',
        state: { olderTransferFee: { transferFeeBasisPoints: 100 }, newerTransferFee: { transferFeeBasisPoints: 690 } },
      },
    ];
    replies.getAccountInfo = () => account('spl-token-2022', 'mint', { decimals: 5, extensions });
    expect((await make().getMint(USDC_MINT))?.powers).toEqual({
      untradeable: false,
      canTakeBack: true,
      transferHook: false,
      transferFeePct: 6.9,
    });
    expect(powersOf([{ extension: 'nonTransferable' }]).untradeable).toBe(true);
    expect(powersOf([{ extension: 'defaultAccountState', state: { accountState: 'frozen' } }]).untradeable).toBe(true);
    // A delegate that was given up is no danger.
    expect(powersOf([{ extension: 'permanentDelegate', state: { delegate: null } }]).canTakeBack).toBe(false);
  });

  it('tells ordinary wallets from vaults and pools', async () => {
    const owned = (owner: string) => ({ data: ['', 'base64'], executable: false, lamports: 1, owner, space: 0 });
    const system = '11111111111111111111111111111111';
    // Raydium's pool authority: no program owns it, but no one has a key for it either.
    const offCurve = '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1';
    replies.getMultipleAccounts = () =>
      value([owned(system), null, owned('stakecNP3FpiExZPCgZfqRgumVzi6dNqnfrjwXyTgeH'), owned('whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'), owned(system)]);
    expect(await make().getHolderKinds([wallet, wallet, wallet, wallet, offCurve])).toEqual(['wallet', 'wallet', 'vault', 'pool', 'vault']);
    delete replies.getMultipleAccounts;
    await expect(make().getHolderKinds([wallet])).rejects.toThrow('Solana RPC failed');
  });

  it('asks again when the first answer is an error', async () => {
    let busy = 2;
    replies.getBalance = () => value(7);
    const real = replies.getBalance;
    Object.defineProperty(replies, 'getBalance', { configurable: true, enumerable: true, get: () => (busy-- > 0 ? undefined : real) });
    replies.getTokenAccountsByOwner = () => value([]);
    expect((await make().getBalances(wallet)).sol).toBe(7n);
    expect(methods.filter((m) => m === 'getBalance')).toHaveLength(3);
  });

  it('knows what is not a token', async () => {
    for (const reply of [
      value(null),
      account('spl-token', 'account', { mint: USDC_MINT }),
      account('stake', 'mint', { decimals: 5 }),
      value({ data: ['', 'base64'], executable: false, lamports: 1, owner: wallet, space: 0 }),
    ]) {
      replies.getAccountInfo = () => reply;
      expect(await make().getMint(USDC_MINT)).toBeNull();
    }
  });

  it('adds up balances, and gives null only for the one that failed', async () => {
    const token = (amount: string) => ({ pubkey: wallet, account: { data: { parsed: { info: { tokenAmount: { amount } } } } } });
    replies.getBalance = () => value(1_500_000_000);
    replies.getTokenAccountsByOwner = ([, { mint }]) => value(mint === SKR_MINT ? [] : [token('5000000'), token('250000')]);
    expect(await make().getBalances(wallet)).toEqual({ sol: 1_500_000_000n, usdc: 5_250_000n, skr: 0n });
    delete replies.getBalance;
    expect(await make().getBalances(wallet)).toEqual({ sol: null, usdc: 5_250_000n, skr: 0n });
  });

  it('calls a transaction expired only when the network says its blockhash can no longer be used', async () => {
    const asked: any[] = [];
    const landing = (status: unknown, valid: boolean, blockhash: string | null) => {
      replies.isBlockhashValid = (params) => (asked.push(params), value(valid));
      replies.getSignatureStatuses = () => value([status]);
      return make().getLanding(SIGNATURE, blockhash);
    };
    const BLOCKHASH = 'GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT4Zkd3EittNR1W';
    const status = (confirmationStatus: string, err: unknown = null) => ({ slot: 1, confirmations: 1, err, confirmationStatus });
    expect(await landing(status('confirmed'), false, BLOCKHASH)).toBe('success');
    expect(await landing(status('finalized', { InstructionError: [3, { Custom: 6001 }] }), false, BLOCKHASH)).toBe('failed');
    expect(await landing(status('processed'), false, BLOCKHASH)).toBe('pending');
    expect(await landing(null, true, BLOCKHASH)).toBe('pending');
    expect(await landing(null, false, BLOCKHASH)).toBe('expired');
    expect(asked.at(-1)).toEqual([BLOCKHASH, { commitment: 'confirmed' }]);
    asked.length = 0;
    expect(await landing(null, false, null)).toBe('pending');
    expect(asked).toHaveLength(0);
  });

  it('reads the addresses in lookup tables', async () => {
    const table = createWallet().address;
    const inside = [createWallet().address, createWallet().address];
    replies.getMultipleAccounts = () =>
      value([
        {
          data: {
            program: 'address-lookup-table',
            parsed: {
              type: 'lookupTable',
              info: { addresses: inside, authority: wallet, deactivationSlot: '18446744073709551615', lastExtendedSlot: '1', lastExtendedSlotStartIndex: 0 },
            },
            space: 120,
          },
          executable: false,
          lamports: 1,
          owner: 'AddressLookupTab1e1111111111111111111111111',
          space: 120,
        },
      ]);
    expect(await make().getLookupTables([table])).toEqual({ [table]: inside });
    expect(await make().getLookupTables([])).toEqual({});
  });

  it('sends with the network check first, and only a failed check counts as not sent', async () => {
    const sent: any[] = [];
    replies.sendTransaction = (params) => (sent.push(params), SIGNATURE);
    expect(await make().sendTransaction('AQID', { check: true })).toBe('sent');
    expect(await make().sendTransaction('AQID', { check: false })).toBe('sent');
    expect(sent.map(([wire, o]) => [wire, o.encoding, o.skipPreflight])).toEqual([
      ['AQID', 'base64', false],
      ['AQID', 'base64', true],
    ]);
    replies.sendTransaction = () => ({
      rpcError: { code: -32002, message: 'Transaction simulation failed', data: { err: 'BlockhashNotFound', logs: [], accounts: null, unitsConsumed: 0 } },
    });
    expect(await make().sendTransaction('AQID', { check: true })).toBe('refused');
    expect(log.text()).toContain('solana send failed: refused (BLOCKHASH_NOT_FOUND)');
    replies.sendTransaction = () => ({
      rpcError: {
        code: -32002,
        message: 'Transaction simulation failed',
        data: {
          err: { InstructionError: [4, { Custom: 6001 }] },
          logs: [
            'Program L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95 invoke [1]',
            'Program L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95 failed: custom program error: 0x1771',
          ],
          accounts: null,
          unitsConsumed: 0,
        },
      },
    });
    expect(await make().sendTransaction('AQID', { check: true })).toBe('refused');
    expect(log.text()).toContain('solana send failed: refused (Phantom Lighthouse failed: custom program error: 0x1771)');
    delete replies.sendTransaction;
    expect(await make().sendTransaction('AQID', { check: true })).toBe('unknown');
    expect(await createChain({ rpcUrl: undefined, logger: log.logger }).sendTransaction('AQID', { check: true })).toBe('unknown');
    expect(log.text()).not.toContain('rpc-key-value');
  });

  it('reads why a landed transaction failed, from its own logs', async () => {
    const logs = [
      'Program ComputeBudget111111111111111111111111111111 invoke [1]',
      'Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 invoke [1]',
      'Program log: Error: SlippageToleranceExceeded',
      'Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 failed: custom program error: 0x1771',
    ];
    const asked: any[] = [];
    replies.getTransaction = (params) => (
      asked.push(params),
      { slot: 1, blockTime: null, transaction: null, meta: { err: { InstructionError: [1, { Custom: 6001 }] }, logMessages: logs } }
    );
    expect(await make().getFailure(SIGNATURE)).toBe('Jupiter failed: custom program error: 0x1771');
    expect(asked[0]?.[0]).toBe(SIGNATURE);
    expect(asked[0]?.[1]).toMatchObject({ encoding: 'json', maxSupportedTransactionVersion: 0 });
    replies.getTransaction = () => null;
    expect(await make().getFailure(SIGNATURE)).toBeNull();
    delete replies.getTransaction;
    expect(await make().getFailure(SIGNATURE)).toBeNull();
    expect(log.text()).not.toContain('rpc-key-value');
  });

  it('names the program that stopped a buy', () => {
    const lighthouse = 'Program L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95 failed: custom program error: 0x1772';
    expect(failureLine(['Program L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95 invoke [1]', lighthouse], null)).toBe(
      'Phantom Lighthouse failed: custom program error: 0x1772',
    );
    expect(failureLine(['Program Abc123 failed: x'], null)).toBe('Abc123 failed: x');
    expect(failureLine([], { InstructionError: [2, { Custom: 1 }] })).toBe('{"InstructionError":[2,{"Custom":1}]}');
    expect(failureLine(null, 'InsufficientFundsForFee')).toBe('InsufficientFundsForFee');
    expect(failureLine(undefined, null)).toBeNull();
    expect(failureLine([`Program X failed: ${'a'.repeat(500)}`], null)).toHaveLength(200);
  });

  it('fails without the key in the error or the log', async () => {
    const results = await Promise.allSettled([make(), createChain({ rpcUrl: undefined, logger: log.logger })].flatMap((chain) => [
      chain.getMint(USDC_MINT),
      chain.getLanding(SIGNATURE, 'GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT4Zkd3EittNR1W'),
    ]));
    for (const result of results) {
      const err = (result as PromiseRejectedResult).reason as Error;
      expect(err.name).toBe('ChainError');
      expect(`${err.message}${err.stack}`).not.toContain('rpc-key-value');
    }
    expect(log.text()).toContain('solana rpc failed');
    expect(log.text()).not.toContain('rpc-key-value');
  });
});

describe('amounts', () => {
  it('writes base units exactly', () => {
    expect([0n, 1n, 1_500_000n, 10_000_000n].map((n) => fromBaseUnits(n, 6))).toEqual(['0', '0.000001', '1.5', '10']);
    expect(fromBaseUnits(123_456_789_012_345_678_901n, 9)).toBe('123456789012.345678901');
    expect(fromBaseUnits(42n, 0)).toBe('42');
  });

  it('rounds up what is missing', () => {
    expect(ceilUnits(1n, 9, 4)).toBe('0.0001');
    expect(ceilUnits(150_000_000n, 9, 4)).toBe('0.15');
    expect(ceilUnits(6_543_211n, 6, 2)).toBe('6.55');
    expect(ceilUnits(7n, 1, 4)).toBe('0.7');
  });
});
