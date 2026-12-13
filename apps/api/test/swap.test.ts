import { getBase58Decoder } from '@solana/kit';
import { SKR_MINT, USDC_MINT, WSOL_MINT } from '@thermal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/types.js';
import { signSession } from '../src/lib/session.js';
import type { Balances, ChainService, LandingState, SendState } from '../src/services/chain.js';
import { createMarket } from '../src/services/market.js';
import { fakeCoinGecko } from './helpers/coingecko.js';
import { powersOf } from '../src/services/chain.js';
import { buildTransaction, decode, fakeJupiter, signTransaction, SIGNATURE, walletCopy } from './helpers/jupiter.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { createWallet, type TestWallet } from './helpers/wallet.js';

const SECRET = 'unit-test-session-secret-0123456789';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const NOT_A_TOKEN = createWallet().address;

let db: Db;
let clock: number;
let cg: ReturnType<typeof fakeCoinGecko>;
let jup: ReturnType<typeof fakeJupiter>;
let log: ReturnType<typeof captureLogger>;
let app: ReturnType<typeof createApp>;
let balances: Balances;
let landing: ReturnType<typeof vi.fn<ChainService['getLanding']>>;
let sends: ReturnType<typeof vi.fn<ChainService['sendTransaction']>>;
let tables: ReturnType<typeof vi.fn<ChainService['getLookupTables']>>;
let failure: ReturnType<typeof vi.fn<ChainService['getFailure']>>;
let onBuy: ReturnType<typeof vi.fn<(wallet: string) => void>>;
let user: TestWallet;
/** Every response body. */
let seen: string;

beforeAll(async () => void ({ db } = await createTestDb()));
afterAll(() => db.close());

const price = (mint: string, value: string) =>
  cg.tokens.set(mint, { name: '', symbol: '', image: '', price: value, change: '0' });

beforeEach(() => {
  clock = Date.parse('2026-12-12T10:00:00Z');
  log = captureLogger();
  cg = fakeCoinGecko(log.logger);
  jup = fakeJupiter(log.logger);
  price(WSOL_MINT, '50');
  price(USDC_MINT, '1.0014');
  price(SKR_MINT, '0.008');
  jup.state.prices = {
    [WSOL_MINT]: { usd: 50.1, decimals: 9 },
    [USDC_MINT]: { usd: 0.9998, decimals: 6 },
    [SKR_MINT]: { usd: 0.0081, decimals: 6 },
  };
  balances = { sol: 2_000_000_000n, usdc: 25_500_000n, skr: 0n };
  landing = vi.fn(async (): Promise<LandingState> => 'pending');
  sends = vi.fn(async (): Promise<SendState> => 'sent');
  tables = vi.fn(async () => ({}));
  failure = vi.fn(async (): Promise<string | null> => null);
  onBuy = vi.fn();
  user = createWallet();
  seen = '';
  app = makeApp();
});

/** A new app has empty memory, like the server after a restart. */
const makeApp = () =>
  createApp({
    db,
    logger: log.logger,
    coingecko: cg.service,
    market: createMarket({ coingecko: cg.service, now: () => clock }),
    solana: { checkSeekerGenesisToken: async () => null, holdsSkr: async () => false },
    trade: {
      coingecko: cg.service,
      jupiter: jup.service,
      chain: {
        getHolderKinds: async () => [],
        getMint: async (mint) => (mint === NOT_A_TOKEN ? null : { decimals: 5, mintAuthority: null, freezeAuthority: null, powers: powersOf() }),
        getBalances: async () => balances,
        getLanding: landing,
        getLookupTables: tables,
        sendTransaction: sends,
        getFailure: failure,
      },
      answerWithinMs: 100,
      watchEveryMs: 20,
    },
    jwtSecret: SECRET,
    now: () => clock,
    onBuy,
  });

async function send(method: string, path: string, body?: unknown, as: TestWallet | null = user) {
  const token = as && (await signSession(SECRET, as.address, 'wallet', Math.floor(Date.now() / 1000)));
  const res = await app.request(path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  seen += text;
  return { status: res.status, headers: res.headers, body: JSON.parse(text) };
}
const order = (over: Record<string, unknown> = {}, as?: TestWallet | null) =>
  send('POST', '/v1/swap/order', { payWith: 'SOL', outputMint: BONK, usd: 10, ...over }, as);
const execute = (requestId: string, signedTransaction: string, as?: TestWallet) =>
  send('POST', '/v1/swap/execute', { requestId, signedTransaction }, as);
const codeOf = (r: { status: number; body: any }) => [r.status, r.body.error?.code];

/** An order, signed by the user. */
async function approved() {
  const { body } = await order();
  return {
    requestId: body.requestId as string,
    issued: body.transaction as string,
    signed: signTransaction(user, body.transaction),
  };
}

describe('POST /v1/swap/order', () => {
  it('turns dollars into input units with our own price, for the signed-in wallet', async () => {
    const res = await order();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.body).toEqual({
      requestId: 'request-1',
      transaction: expect.any(String),
      in: { mint: WSOL_MINT, symbol: 'SOL', amount: '0.2', usd: 10.02 },
      out: { mint: BONK, amount: '10' },
      priceImpactPct: -0.05,
      // 0.1% of $10.02, and 10,000 lamports at $50.
      feeUsd: 0.0105,
      expiresAt: clock / 1000 + 50,
      problem: null,
    });
    const [call] = jup.orders();
    expect(Object.fromEntries(call!.url.searchParams)).toEqual({
      inputMint: WSOL_MINT,
      outputMint: BONK,
      amount: '200000000',
      taker: user.address,
      excludeRouters: 'jupiterz',
    });
    expect(call!.headers['x-api-key']).toBe('jup-key-value');
  });

  it('counts USDC as a dollar, and pays with SKR too', async () => {
    expect((await order({ payWith: 'USDC' })).body.in).toEqual({ mint: USDC_MINT, symbol: 'USDC', amount: '10', usd: 10 });
    expect((await order({ payWith: 'SKR' })).body.in).toMatchObject({ mint: SKR_MINT, amount: '1250' });
  });

  it('never takes a taker, a mint or an amount from the body', async () => {
    const other = createWallet().address;
    for (const extra of [{ taker: other }, { amount: '999999999999' }, { inputMint: BONK }, { receiver: other }]) {
      expect(codeOf(await order(extra))).toEqual([400, 'VALIDATION_ERROR']);
    }
    expect(jup.calls).toHaveLength(0);
  });

  it('enforces the limits whatever the app sends', async () => {
    for (const usd of [100.01, 1e9, 1e308]) expect(codeOf(await order({ usd })), `${usd}`).toEqual([400, 'AMOUNT_TOO_LARGE']);
    for (const usd of [0.99, 0, -50]) expect(codeOf(await order({ usd })), `${usd}`).toEqual([400, 'AMOUNT_TOO_SMALL']);
    for (const usd of ['100', null, [5], {}]) expect((await order({ usd })).status, `${usd}`).toBe(400);
    expect(jup.calls).toHaveLength(0);
    for (const usd of [1, 99.5]) expect((await order({ usd })).status).toBe(200);
  });

  it('refuses without a price we can trust', async () => {
    for (const bad of ['0', '-3', 'abc']) {
      price(WSOL_MINT, bad);
      expect(codeOf(await order()), bad).toEqual([503, 'PRICE_UNAVAILABLE']);
      clock += 60_000;
    }
    cg.tokens.delete(WSOL_MINT);
    expect(codeOf(await order())).toEqual([503, 'PRICE_UNAVAILABLE']);
    price(USDC_MINT, '0.9');
    clock += 60_000;
    expect(codeOf(await order({ payWith: 'USDC' }))).toEqual([503, 'PRICE_UNAVAILABLE']);
    expect(jup.calls).toHaveLength(0);
  });

  it('does not use an old price when CoinGecko fails', async () => {
    await order();
    cg.state.fail = () => 500;
    clock += 19_000;
    expect((await order()).status).toBe(200);
    clock += 1_000;
    expect(codeOf(await order())).toEqual([503, 'PRICE_UNAVAILABLE']);
  });

  it('refuses when the quoted value does not match: our price may be wrong', async () => {
    // At 5, a $100 buy would really spend $1,000.
    for (const wrong of ['5', '500', '53', '47']) {
      price(WSOL_MINT, wrong);
      expect(codeOf(await order({ usd: 100 })), wrong).toEqual([503, 'PRICE_UNAVAILABLE']);
      clock += 60_000;
    }
    price(WSOL_MINT, '48.5');
    // 3% off is fine for a small buy, but at the cap it would go over it.
    expect((await order({ usd: 50 })).status).toBe(200);
    expect(codeOf(await order({ usd: 100 }))).toEqual([503, 'PRICE_UNAVAILABLE']);
    jup.state.order = { inUsdValue: undefined };
    expect(codeOf(await order())).toEqual([503, 'PRICE_UNAVAILABLE']);
  });

  it('refuses bad output tokens', async () => {
    expect(codeOf(await order({ outputMint: 'nope' }))).toEqual([400, 'VALIDATION_ERROR']);
    expect(codeOf(await order({ outputMint: WSOL_MINT }))).toEqual([400, 'SAME_TOKEN']);
    expect(codeOf(await order({ outputMint: '11111111111111111111111111111111' }))).toEqual([400, 'SAME_TOKEN']);
    expect(codeOf(await order({ outputMint: USDC_MINT, payWith: 'USDC' }))).toEqual([400, 'SAME_TOKEN']);
    expect(codeOf(await order({ outputMint: NOT_A_TOKEN }))).toEqual([400, 'INVALID_TOKEN']);
    expect(jup.calls).toHaveLength(0);
  });

  it('still quotes when the wallet lacks funds, and says how much is missing', async () => {
    jup.state.order = { transaction: '', errorCode: 1, errorMessage: 'raw upstream text', signatureFeePayer: null };
    balances = { sol: 50_000_000n, usdc: 3_456_789n, skr: null };
    const res = await order();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      transaction: null,
      in: { amount: '0.2' },
      out: { amount: '10' },
      feeUsd: null,
      expiresAt: null,
      problem: {
        code: 'NOT_ENOUGH_FUNDS',
        message: 'You need about 0.15 SOL more for this buy, plus a little for the network fee.',
      },
    });
    expect((await order({ payWith: 'USDC' })).body.problem.message).toBe('You need about 6.55 USDC more for this buy.');
    // Balance unknown: no made-up number.
    expect((await order({ payWith: 'SKR' })).body.problem.message).toBe('You need more SKR for this buy.');
    // Enough for the buy, so only the fee is missing.
    balances.sol = 200_000_000n;
    expect((await order()).body.problem.code).toBe('NOT_ENOUGH_SOL_FOR_FEES');
    expect(codeOf(await execute(res.body.requestId, buildTransaction(user.address)))).toEqual([404, 'ORDER_NOT_FOUND']);
    expect(seen).not.toContain('raw upstream');
  });

  it("maps Jupiter's codes per router", async () => {
    const problem = async (router: string, errorCode: number | null, transaction: string | null = '') => {
      jup.state.order = { router, errorCode, transaction, errorMessage: 'raw upstream text' };
      return (await order()).body.problem.code;
    };
    for (const router of ['metis', 'dflow', 'okx']) {
      expect(await problem(router, 2)).toBe('NOT_ENOUGH_SOL_FOR_FEES');
      expect(await problem(router, 3)).toBe('NOT_ENOUGH_SOL_FOR_FEES');
    }
    expect(await problem('jupiterz', 2)).toBe('CANNOT_BUILD');
    expect(await problem('jupiterz', 3)).toBe('CANNOT_BUILD');
    expect(await problem('metis', 99)).toBe('CANNOT_BUILD');
    expect(await problem('metis', null, null)).toBe('CANNOT_BUILD');
    expect(seen).not.toContain('raw upstream');
  });

  it('answers upstream failures with our own errors', async () => {
    const reply = async (status: number, body: unknown = { error: 'raw upstream text' }) => {
      jup.state.orderReply = { status, body };
      return codeOf(await order());
    };
    expect(await reply(400)).toEqual([422, 'NO_ROUTE']);
    expect(await reply(429)).toEqual([503, 'BUSY']);
    expect(await reply(500)).toEqual([502, 'SWAP_UNAVAILABLE']);
    expect(await reply(200, { hello: 1 })).toEqual([502, 'SWAP_UNAVAILABLE']);
    expect(seen + log.text()).not.toContain('raw upstream');
  });

  it('refuses a reply that is not what we asked for', async () => {
    const other = createWallet().address;
    for (const wrong of [
      { inAmount: '200000001' },
      { outputMint: USDC_MINT },
      { inputMint: USDC_MINT },
      { taker: other },
      { transaction: buildTransaction(other) },
      { transaction: 'AAAA' },
    ]) {
      jup.state.order = wrong;
      expect(codeOf(await order()), Object.keys(wrong)[0]).toEqual([502, 'SWAP_UNAVAILABLE']);
    }
  });

  it("uses the market maker's expiry, and leaves its costs out of the fee", async () => {
    const maker = createWallet().address;
    jup.state.order = {
      router: 'jupiterz',
      transaction: buildTransaction(user.address, maker),
      expireAt: String(clock / 1000 + 59),
      feeBps: 0,
      signatureFeePayer: maker,
      prioritizationFeePayer: maker,
      rentFeeLamports: 1_000_000,
    };
    expect((await order()).body).toMatchObject({ expiresAt: clock / 1000 + 59, feeUsd: 0.05 });
  });

  it('needs sign-in, and allows 20 a minute per wallet', async () => {
    expect(codeOf(await order({}, null))).toEqual([401, 'UNAUTHORIZED']);
    for (let i = 0; i < 20; i++) expect((await order()).status).toBe(200);
    expect(codeOf(await order())).toEqual([429, 'RATE_LIMITED']);
    expect((await order({}, createWallet())).status).toBe(200);
  });
});

describe('POST /v1/swap/execute', () => {
  it('sends our transaction with the user signature, and reports the result', async () => {
    const { requestId, issued, signed } = await approved();
    const res = await execute(requestId, signed);
    expect(res.body).toEqual({ status: 'success', signature: SIGNATURE, outAmount: '9.9', problem: null });
    const [call] = jup.executes();
    expect(call!.body.requestId).toBe(requestId);
    const bytes = (wire: string) => Buffer.from(Uint8Array.from(decode(wire).messageBytes)).toString('hex');
    expect(bytes(call!.body.signedTransaction)).toBe(bytes(issued));
    expect(call!.body.signedTransaction).toBe(signed);
    expect(onBuy).toHaveBeenCalledExactlyOnceWith(user.address);
  });

  it('sends nothing for a changed transaction', async () => {
    const { requestId, signed } = await approved();
    const changed = signTransaction(user, buildTransaction(user.address));
    expect(codeOf(await execute(requestId, changed))).toEqual([400, 'TRANSACTION_CHANGED']);
    for (const bad of ['AAAA', 'AAAAAAAAAAAAAAAA']) {
      expect((await execute(requestId, bad)).body.error.code).toMatch(/^(BAD_TRANSACTION|TRANSACTION_CHANGED|BAD_SIGNATURE)$/);
    }
    expect(codeOf(await execute(requestId, 'not base64!'))).toEqual([400, 'VALIDATION_ERROR']);
    expect(jup.executes()).toHaveLength(0);
    expect(sends).not.toHaveBeenCalled();
    // The real one still works after that.
    expect((await execute(requestId, signed)).body.status).toBe('success');
  });

  it('sends nothing without a valid signature of this wallet', async () => {
    const { requestId, issued } = await approved();
    const thief = createWallet();
    for (const bad of [issued, signTransaction(thief, issued, user.address)]) {
      expect(codeOf(await execute(requestId, bad))).toEqual([400, 'BAD_SIGNATURE']);
    }
    expect(jup.executes()).toHaveLength(0);
  });

  it('passes on no other signature from the request', async () => {
    const maker = createWallet();
    jup.state.order = { router: 'jupiterz', transaction: buildTransaction(user.address, maker.address) };
    const { requestId, signed } = await approved();
    await execute(requestId, signTransaction(user, signed, maker.address));
    const sent = decode(jup.executes()[0]!.body.signedTransaction);
    expect(sent.signatures[maker.address as never]).toBeNull();
    expect(sent.signatures[user.address as never]).not.toBeNull();
  });

  it("treats another wallet's order as unknown", async () => {
    const { requestId, signed } = await approved();
    expect(codeOf(await execute(requestId, signed, createWallet()))).toEqual([404, 'ORDER_NOT_FOUND']);
    // Also after it was sent.
    await execute(requestId, signed);
    expect(codeOf(await execute(requestId, signed, createWallet()))).toEqual([404, 'ORDER_NOT_FOUND']);
    expect(jup.executes()).toHaveLength(1);
  });

  it('refuses an expired order', async () => {
    const { requestId, signed } = await approved();
    clock += 50_000;
    expect(codeOf(await execute(requestId, signed))).toEqual([409, 'ORDER_EXPIRED']);
    expect(jup.executes()).toHaveLength(0);
  });

  it('a repeat during the first call waits for it and gets the same result', async () => {
    let finish = (_: { status: number; body: unknown }) => {};
    jup.state.execute = () => new Promise((resolve) => (finish = resolve));
    const { requestId, signed } = await approved();
    const first = execute(requestId, signed);
    const repeat = execute(requestId, signed);
    await vi.waitFor(() => expect(jup.executes()).toHaveLength(1));
    finish({ status: 200, body: { status: 'Success', signature: SIGNATURE, code: 0, totalOutputAmount: '990000' } });
    expect((await first).body).toEqual({ status: 'success', signature: SIGNATURE, outAmount: '9.9', problem: null });
    expect((await repeat).body).toEqual((await first).body);
    expect(jup.executes()).toHaveLength(1);
    expect(onBuy).toHaveBeenCalledTimes(1);
  });

  it('a repeat afterwards gets the stored result for 10 minutes, also once the order expired', async () => {
    const { requestId, signed } = await approved();
    // Sent as late as possible.
    clock += 49_000;
    const first = (await execute(requestId, signed)).body;
    for (const wait of [0, 5 * 60_000, 5 * 60_000]) {
      clock += wait;
      const res = await execute(requestId, signed);
      expect([res.status, res.body]).toEqual([200, first]);
    }
    expect(jup.executes()).toHaveLength(1);
    expect(onBuy).toHaveBeenCalledTimes(1);
  });

  it('a repeat gets a stored failure too, and does not try again', async () => {
    jup.state.execute = async () => ({ status: 200, body: { status: 'Failed', code: -2004 } });
    const { requestId, signed } = await approved();
    const first = (await execute(requestId, signed)).body;
    expect((await execute(requestId, signed)).body).toEqual(first);
    expect(jup.executes()).toHaveLength(1);
  });

  it('a repeat with a different transaction is refused', async () => {
    const { requestId, signed } = await approved();
    await execute(requestId, signed);
    const other = await approved();
    expect(codeOf(await execute(requestId, other.signed))).toEqual([400, 'TRANSACTION_CHANGED']);
    expect(codeOf(await execute(requestId, signTransaction(createWallet(), signed, user.address)))).toEqual([400, 'BAD_SIGNATURE']);
    expect(jup.executes()).toHaveLength(1);
  });

  it('a repeat after a restart looks at the chain, sends nothing, and does not invite a new buy', async () => {
    const { requestId, signed } = await approved();
    const own = getBase58Decoder().decode(decode(signed).signatures[user.address as never]!);
    await execute(requestId, signed);
    app = makeApp();
    const res = await execute(requestId, signed);
    expect([res.status, res.body]).toEqual([
      200,
      {
        status: 'unknown',
        signature: own,
        outAmount: null,
        problem: { code: 'STATUS_UNKNOWN', message: expect.stringContaining('before you try again') },
      },
    ]);
    landing.mockResolvedValue('success');
    expect((await execute(requestId, signed)).body).toEqual({ status: 'success', signature: own, outAmount: null, problem: null });
    landing.mockResolvedValue('failed');
    expect((await execute(requestId, signed)).body).toMatchObject({ status: 'failed', problem: { code: 'SWAP_FAILED' } });
    landing.mockRejectedValue(new Error('rpc down'));
    expect((await execute(requestId, signed)).body.status).toBe('unknown');
    // Still refused: no valid signature of this wallet.
    expect(codeOf(await execute(requestId, signed, createWallet()))).toEqual([404, 'ORDER_NOT_FOUND']);
    expect(jup.executes()).toHaveLength(1);
  });

  it('has no signature after a restart when a market maker pays the fee', async () => {
    jup.state.order = { router: 'jupiterz', transaction: buildTransaction(user.address, createWallet().address) };
    const { requestId, signed } = await approved();
    app = makeApp();
    expect((await execute(requestId, signed)).body).toMatchObject({ status: 'unknown', signature: null });
    expect(landing).not.toHaveBeenCalled();
  });

  it('says unknown, with the signature, when Jupiter does not answer', async () => {
    jup.state.execute = () => new Promise(() => {});
    const { requestId, signed } = await approved();
    const res = await execute(requestId, signed);
    const own = getBase58Decoder().decode(decode(signed).signatures[user.address as never]!);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'unknown', signature: own, outAmount: null, problem: { code: 'STATUS_UNKNOWN' } });
    expect(jup.executes()).toHaveLength(1);
    expect(onBuy).not.toHaveBeenCalled();
  });

  it('gives the late result when asked again', async () => {
    let finish = (_: { status: number; body: unknown }) => {};
    jup.state.execute = () => new Promise((resolve) => (finish = resolve));
    const { requestId, signed } = await approved();
    expect((await execute(requestId, signed)).body.status).toBe('unknown');
    finish({ status: 200, body: { status: 'Success', signature: SIGNATURE, code: 0, totalOutputAmount: '990000' } });
    expect((await execute(requestId, signed)).body).toMatchObject({ status: 'success', outAmount: '9.9' });
    expect(jup.executes()).toHaveLength(1);
    expect(onBuy).toHaveBeenCalledTimes(1);
  });

  it('asks the chain when the answer does not settle it, and never sends again', async () => {
    const run = async (state: LandingState | Error, reply: { status: number; body: unknown }) => {
      landing.mockImplementation(async () => {
        if (state instanceof Error) throw state;
        return state;
      });
      jup.state.execute = async () => reply;
      const before = jup.executes().length;
      const { requestId, signed } = await approved();
      const { body } = await execute(requestId, signed);
      expect(jup.executes().length).toBe(before + 1);
      return [body.status, body.problem?.code ?? null];
    };
    const notLanded = { status: 200, body: { status: 'Failed', code: -1000, error: 'raw upstream text', signature: SIGNATURE } };
    expect(await run('pending', notLanded)).toEqual(['unknown', 'STATUS_UNKNOWN']);
    expect(await run('expired', notLanded)).toEqual(['failed', 'ORDER_EXPIRED']);
    expect(await run('failed', notLanded)).toEqual(['failed', 'SWAP_FAILED']);
    expect(await run('success', notLanded)).toEqual(['success', null]);
    expect(await run(new Error('rpc down'), notLanded)).toEqual(['unknown', 'STATUS_UNKNOWN']);
    expect(landing).toHaveBeenCalledWith(SIGNATURE, 'GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT4Zkd3EittNR1W');
    for (const odd of [
      { status: 500, body: { error: 'raw upstream text' } },
      { status: 200, body: 'odd' },
      { status: 200, body: { status: 'Success' } },
      { status: 200, body: { status: 'Failed', code: -4242 } },
    ]) {
      expect(await run('pending', odd)).toEqual(['unknown', 'STATUS_UNKNOWN']);
    }
    expect(seen + log.text()).not.toContain('raw upstream');
  });

  it('maps refusals to our own codes', async () => {
    const run = async (status: number, code?: number) => {
      jup.state.execute = async () => ({ status, body: { status: 'Failed', code, error: 'raw upstream text' } });
      const { requestId, signed } = await approved();
      const { body } = await execute(requestId, signed);
      expect(body).toMatchObject({ status: 'failed', outAmount: null });
      return body.problem.code;
    };
    for (const code of [-1, -1005, -2003]) expect(await run(200, code)).toBe('ORDER_EXPIRED');
    for (const code of [-2, -3, -1002, -1003, -1004, -2002]) expect(await run(400, code)).toBe('NOT_ACCEPTED');
    expect(await run(200, -2004)).toBe('PRICE_MOVED');
    expect(await run(400)).toBe('NOT_ACCEPTED');
    expect(await run(429)).toBe('BUSY');
    expect(landing).not.toHaveBeenCalled();
    expect(onBuy).not.toHaveBeenCalled();
    expect(seen).not.toContain('raw upstream');
  });

  it('has no signature yet for a market maker order that times out', async () => {
    jup.state.order = { router: 'jupiterz', transaction: buildTransaction(user.address, createWallet().address) };
    jup.state.execute = () => new Promise(() => {});
    const { requestId, signed } = await approved();
    expect((await execute(requestId, signed)).body).toMatchObject({ status: 'unknown', signature: null });
  });

  it('needs sign-in, allows 20 a minute, and takes no extra fields', async () => {
    const { requestId, signed } = await approved();
    const body = { requestId, signedTransaction: signed };
    expect((await send('POST', '/v1/swap/execute', body, null)).status).toBe(401);
    expect((await send('POST', '/v1/swap/execute', { ...body, taker: BONK })).status).toBe(400);
    for (let i = 0; i < 19; i++) expect((await execute(requestId, signed)).status).toBe(200);
    expect((await execute(requestId, signed)).status).toBe(429);
    expect(jup.executes()).toHaveLength(1);
  });
});

describe('POST /v1/swap/execute with a copy the wallet changed', () => {
  /** An order, and Phantom's signed copy of it with its own fee and a Lighthouse check. */
  async function phantom(options?: Parameters<typeof walletCopy>[2]) {
    const { body } = await order();
    const copy = walletCopy(user, body.transaction, options);
    const tx = decode(copy);
    const id = getBase58Decoder().decode(tx.signatures[user.address as keyof typeof tx.signatures]!);
    return { requestId: body.requestId as string, copy, id };
  }

  it('sends a copy that is still our buy itself, checked first, and never through Jupiter', async () => {
    const { requestId, copy, id } = await phantom();
    landing.mockResolvedValueOnce('pending').mockResolvedValue('success');
    expect((await execute(requestId, copy)).body).toEqual({ status: 'success', signature: id, outAmount: null, problem: null });
    expect(sends.mock.calls[0]).toEqual([copy, { check: true }]);
    // Sent again while it was not seen yet, without the check.
    expect(sends.mock.calls.slice(1)).toEqual([[copy, { check: false }]]);
    expect(landing).toHaveBeenCalledWith(id, 'GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT4Zkd3EittNR1W');
    expect(jup.executes()).toHaveLength(0);
    expect(onBuy).toHaveBeenCalledExactlyOnceWith(user.address);
    expect(log.text()).toContain('swap wallet copy');
  });

  it('sends it once when the app asks again, and answers the same', async () => {
    const { requestId, copy } = await phantom();
    landing.mockResolvedValue('success');
    const [a, b] = await Promise.all([execute(requestId, copy), execute(requestId, copy)]);
    expect(a.body).toEqual(b.body);
    expect(sends.mock.calls.filter(([, o]) => o.check)).toHaveLength(1);
    expect((await execute(requestId, copy)).body.status).toBe('success');
    expect(sends.mock.calls.filter(([, o]) => o.check)).toHaveLength(1);
    expect(onBuy).toHaveBeenCalledTimes(1);
  });

  it('says nothing was bought when the network check turns it down', async () => {
    const { requestId, copy } = await phantom();
    sends.mockResolvedValue('refused');
    expect((await execute(requestId, copy)).body).toMatchObject({ status: 'failed', problem: { code: 'NOT_ACCEPTED' } });
    expect(log.text()).toContain('swap copy sent to solana: refused');
    expect(log.text()).toContain('swap result failed NOT_ACCEPTED');
    expect(failure).not.toHaveBeenCalled();
    expect(sends).toHaveBeenCalledTimes(1);
    expect(landing).not.toHaveBeenCalled();
  });

  it('tells when it landed but failed, expired, or is not known yet', async () => {
    let { requestId, copy } = await phantom();
    landing.mockResolvedValue('failed');
    failure.mockResolvedValue('Jupiter failed: custom program error: 0x1771');
    expect((await execute(requestId, copy)).body).toMatchObject({ status: 'failed', problem: { code: 'SWAP_FAILED' } });
    // The reason is in the log line itself, so a plain log export shows it.
    expect(log.text()).toContain('swap result failed SWAP_FAILED (Jupiter failed: custom program error: 0x1771)');
    expect(log.text()).toContain('swap copy sent to solana: sent');
    ({ requestId, copy } = await phantom());
    landing.mockResolvedValue('expired');
    expect((await execute(requestId, copy)).body).toMatchObject({ status: 'failed', problem: { code: 'ORDER_EXPIRED' } });
    ({ requestId, copy } = await phantom());
    landing.mockResolvedValue('pending');
    sends.mockResolvedValue('unknown');
    expect((await execute(requestId, copy)).body).toMatchObject({ status: 'unknown', problem: { code: 'STATUS_UNKNOWN' } });
    expect(onBuy).not.toHaveBeenCalled();
  });

  it('watches the newer blockhash when the wallet used one', async () => {
    const { requestId, copy, id } = await phantom({ blockhash: '4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZAMdL4VZHirAn' });
    landing.mockResolvedValue('success');
    expect((await execute(requestId, copy)).body.status).toBe('success');
    expect(landing).toHaveBeenCalledWith(id, '4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZAMdL4VZHirAn');
  });

  it('sends nothing when a step of the buy was changed, dropped or added', async () => {
    const other = createWallet().address;
    const changes: ((steps: any[]) => any[])[] = [
      // Other data in the buy step.
      (steps) => steps.map((s) => (s.programAddress === 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr' ? { ...s, data: new Uint8Array([1]) } : s)),
      // The buy step left out.
      (steps) => steps.filter((s) => s.programAddress !== 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'),
      // A step of an unknown program, here a memo that names someone else.
      (steps) => [...steps, { programAddress: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', accounts: [{ address: other, role: 0 }], data: new Uint8Array([9]) }],
      // A system transfer to someone else.
      (steps) => [...steps, { programAddress: '11111111111111111111111111111111', accounts: [{ address: user.address, role: 3 }, { address: other, role: 1 }], data: new Uint8Array([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]) }],
    ];
    for (const change of changes) {
      const { requestId, copy } = await phantom({ change });
      expect(codeOf(await execute(requestId, copy))).toEqual([400, 'TRANSACTION_CHANGED']);
    }
    // A network fee over 0.005 SOL.
    const costly = await phantom({ units: 1_400_000, microLamports: 4_000_000n });
    expect(codeOf(await execute(costly.requestId, costly.copy))).toEqual([400, 'TRANSACTION_CHANGED']);
    expect(sends).not.toHaveBeenCalled();
    expect(jup.executes()).toHaveLength(0);
  });

  it('sends nothing that another wallet signed, or that someone else must sign too', async () => {
    const { requestId, copy } = await phantom();
    expect(codeOf(await execute(requestId, signTransaction(createWallet(), copy, user.address)))).toEqual([400, 'BAD_SIGNATURE']);
    expect(codeOf(await execute(requestId, copy, createWallet()))).toEqual([404, 'ORDER_NOT_FOUND']);
    jup.state.order = { transaction: buildTransaction(user.address, createWallet().address) };
    const sponsored = await order();
    const changed = walletCopy(user, buildTransaction(user.address));
    expect(codeOf(await execute(sponsored.body.requestId, changed))).toEqual([400, 'TRANSACTION_CHANGED']);
    expect(sends).not.toHaveBeenCalled();
  });

  it('sends nothing after the quote expired, or when the lookup tables cannot be read', async () => {
    let { requestId, copy } = await phantom();
    clock += 51_000;
    expect(codeOf(await execute(requestId, copy))).toEqual([409, 'ORDER_EXPIRED']);
    ({ requestId, copy } = await phantom());
    tables.mockRejectedValue(new Error('rpc'));
    expect(codeOf(await execute(requestId, copy))).toEqual([502, 'SWAP_UNAVAILABLE']);
    expect(sends).not.toHaveBeenCalled();
  });
});

describe('GET /v1/wallet/balances', () => {
  const get = (as: TestWallet | null = user) => send('GET', '/v1/wallet/balances', undefined, as);

  it('returns what the wallet can pay with', async () => {
    const res = await get();
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.body).toEqual({
      sol: { amount: '2', usd: 100 },
      usdc: { amount: '25.5', usd: 25.5 },
      skr: { amount: '0', usd: 0 },
    });
    expect((await get(null)).status).toBe(401);
  });

  it('uses null for what is unknown', async () => {
    balances.skr = null;
    cg.state.fail = () => 500;
    expect((await get()).body).toEqual({
      sol: { amount: '2', usd: null },
      usdc: { amount: '25.5', usd: null },
      skr: { amount: null, usd: null },
    });
  });
});

it('keeps addresses, transactions and keys out of logs and answers', async () => {
  const { requestId, signed, issued } = await approved();
  await execute(requestId, signed);
  await send('GET', '/v1/wallet/balances');
  jup.state.order = { transaction: '', errorCode: 1 };
  await order();
  for (const text of [log.text(), seen]) {
    expect(text).not.toContain(user.address);
    expect(text).not.toContain(signed);
    expect(text).not.toMatch(/key-value|unit-test-session/);
  }
  for (const secret of [issued, SIGNATURE, requestId]) expect(log.text()).not.toContain(secret);
});

it('answers 503 when buying is not set up', async () => {
  app = createApp({ logger: log.logger });
  expect((await order()).status).toBe(503);
  expect((await execute('x', 'AAAA')).status).toBe(503);
  expect((await send('GET', '/v1/wallet/balances')).status).toBe(503);
  expect((await send('GET', `/v1/token/${BONK}`)).status).toBe(503);
});
