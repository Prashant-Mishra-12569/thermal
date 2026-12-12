import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSolana, SKR_MINT } from '../src/services/solana.js';
import { captureLogger } from './helpers/log.js';
import { createWallet } from './helpers/wallet.js';

/** Runs the real RPC client against a local JSON-RPC server. */
describe('solana service', () => {
  const wallet = createWallet().address;
  let server: Server;
  let rpcUrl: string;
  let reply: { status: number; value: unknown };
  let requests: { method: string; params: unknown[] }[];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const { id, method, params } = JSON.parse(body);
        requests.push({ method, params });
        res.writeHead(reply.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { context: { slot: 1 }, value: reply.value } }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    rpcUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/?api-key=rpc-key-value`;
  });
  afterAll(() => void server.close());
  beforeEach(() => {
    requests = [];
    reply = { status: 200, value: [] };
  });

  const account = (amount: string) => ({
    pubkey: wallet,
    account: { data: { parsed: { info: { mint: SKR_MINT, tokenAmount: { amount } } } } },
  });

  it('holdsSkr needs a positive balance of the SKR mint', async () => {
    const { logger } = captureLogger();
    const solana = createSolana({ rpcUrl, logger });
    expect(await solana.holdsSkr(wallet)).toBe(false);
    reply.value = [account('0')];
    expect(await solana.holdsSkr(wallet)).toBe(false);
    reply.value = [account('0'), account('5000000')];
    expect(await solana.holdsSkr(wallet)).toBe(true);
    expect(requests[0]).toMatchObject({ method: 'getTokenAccountsByOwner', params: [wallet, { mint: SKR_MINT }, {}] });
  });

  it('returns null when the wallet holds no genesis token', async () => {
    const solana = createSolana({ rpcUrl, logger: captureLogger().logger });
    expect(await solana.checkSeekerGenesisToken(wallet)).toBeNull();
  });

  it('on RPC failure: SGT check throws, SKR check is false, key stays out of logs', async () => {
    reply.status = 500;
    const { logger, text } = captureLogger();
    const solana = createSolana({ rpcUrl, logger });
    await expect(solana.checkSeekerGenesisToken(wallet)).rejects.toThrow();
    expect(await solana.holdsSkr(wallet)).toBe(false);
    expect(text()).toContain('skr check failed');
    expect(text()).not.toContain('rpc-key-value');
  });

  it('behaves the same without an RPC URL', async () => {
    const solana = createSolana({ rpcUrl: undefined, logger: captureLogger().logger });
    await expect(solana.checkSeekerGenesisToken(wallet)).rejects.toThrow('HELIUS_RPC_URL');
    expect(await solana.holdsSkr(wallet)).toBe(false);
  });
});
