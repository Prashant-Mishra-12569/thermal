import type { WalletTrade } from '@thermal/shared';
import { createSignInMessageText } from '@solana/wallet-standard-util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type AppDeps } from '../src/app.js';
import { deleteExpiredNonces } from '../src/db/nonces.js';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/types.js';
import { signSession } from '../src/lib/session.js';
import { createCoinGecko, CoinGeckoError, type WalletTradesOptions } from '../src/services/coingecko.js';
import type { SiwsInput } from '../src/services/siws.js';
import { captureLogger } from './helpers/log.js';
import { createTestDb } from './helpers/pglite.js';
import { createWallet, type TestWallet } from './helpers/wallet.js';

const DOMAIN = 'thermal.test';
const SECRET = 'unit-test-session-secret-0123456789';
const b64 = (data: string | Uint8Array) => Buffer.from(data as Uint8Array).toString('base64');

let db: Db;
let clock: number;
let log: ReturnType<typeof captureLogger>;
let sgt: ReturnType<typeof vi.fn<(address: string) => Promise<string | null>>>;
let skr: ReturnType<typeof vi.fn<(address: string) => Promise<boolean>>>;
let trades: ReturnType<typeof vi.fn<(address: string, o?: WalletTradesOptions) => Promise<WalletTrade[]>>>;

beforeAll(async () => {
  ({ db } = await createTestDb());
  await migrate(db);
});
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec('DELETE FROM users; DELETE FROM nonces; DELETE FROM holdings; DELETE FROM rooms;');
  clock = Date.now();
  log = captureLogger();
  sgt = vi.fn(async () => null);
  skr = vi.fn(async () => false);
  trades = vi.fn(async () => []);
});

function makeApp(over: AppDeps = {}) {
  const app = createApp({
    db,
    logger: log.logger,
    coingecko: { getWalletTrades: trades },
    solana: { checkSeekerGenesisToken: sgt, holdsSkr: skr },
    jwtSecret: SECRET,
    appDomain: DOMAIN,
    now: () => clock,
    ...over,
  });
  const send = async (method: string, path: string, body?: unknown, token?: string) => {
    const res = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return { status: res.status, headers: res.headers, body: (await res.json()) as any };
  };
  const nonce = async (wallet: TestWallet): Promise<SiwsInput> =>
    (await send('POST', '/v1/auth/nonce', { address: wallet.address })).body.input;
  const signIn = async (wallet: TestWallet) => {
    const input = await nonce(wallet);
    return send('POST', '/v1/auth/verify', { input, output: signed(wallet, input) });
  };
  return { send, nonce, signIn };
}

/** What a wallet's signIn() returns, base64-encoded. `shown` is the text the wallet really signed. */
function signed(wallet: TestWallet, input: SiwsInput, shown: Partial<SiwsInput> = {}) {
  const text = createSignInMessageText({ ...input, ...shown });
  return {
    account: { address: wallet.address, publicKey: wallet.publicKey },
    signedMessage: b64(text),
    signature: b64(wallet.sign(text)),
  };
}

/** 'a' is the oldest, and each next letter is four days later. */
const dayOf = (txHash: string) => new Date(Date.parse('2026-11-30T04:43:15Z') + (txHash.charCodeAt(0) - 97) * 4 * 86_400_000).toISOString();

const trade = (txHash: string, isAnomalous = false, at = dayOf(txHash), usd = '25'): WalletTrade => ({
  kind: 'buy',
  block_timestamp: at,
  tx_hash: txHash,
  pool_address: 'p',
  from_token_address: 'a',
  to_token_address: 'b',
  from_token_amount: '1',
  to_token_amount: '1',
  price_to_in_usd: '1',
  volume_in_usd: usd,
  is_anomalous: isAnomalous,
});

const userRow = async (wallet: string) => (await db.query('SELECT * FROM users WHERE wallet = $1', [wallet]))[0];

describe('POST /v1/auth/nonce', () => {
  it('issues a full sign-in input', async () => {
    const wallet = createWallet();
    const { send } = makeApp();
    const res = await send('POST', '/v1/auth/nonce', { address: wallet.address });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const { input } = res.body;
    expect(input).toEqual({
      domain: DOMAIN,
      address: wallet.address,
      statement: "Sign in to Thermal. It's free and doesn't move any money.",
      uri: `https://${DOMAIN}`,
      version: '1',
      chainId: 'solana:mainnet',
      nonce: expect.stringMatching(/^[0-9a-f]{32}$/),
      issuedAt: new Date(Math.floor(clock / 1000) * 1000).toISOString(),
      expirationTime: expect.any(String),
    });
    expect(Date.parse(input.expirationTime) - Date.parse(input.issuedAt)).toBe(600_000);
  });

  it('rejects bad addresses and bad JSON', async () => {
    const { send } = makeApp();
    for (const body of [[], { address: 'nope' }, { address: '0x' + 'a'.repeat(40) }]) {
      const res = await send('POST', '/v1/auth/nonce', body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await send('POST', '/v1/auth/nonce', '{oops')).body.error.code).toBe('BAD_REQUEST');
  });

  it('allows 10 per minute per IP, then 429', async () => {
    const { send } = makeApp();
    const body = { address: createWallet().address };
    for (let i = 0; i < 10; i++) expect((await send('POST', '/v1/auth/nonce', body)).status).toBe(200);
    const res = await send('POST', '/v1/auth/nonce', body);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    clock += 60_001;
    expect((await send('POST', '/v1/auth/nonce', body)).status).toBe(200);
  });

  it('cleanup removes only expired nonces', async () => {
    const { nonce } = makeApp();
    await nonce(createWallet());
    await deleteExpiredNonces(db, Math.floor(clock / 1000));
    expect(await db.query('SELECT 1 FROM nonces')).toHaveLength(1);
    await deleteExpiredNonces(db, Math.floor(clock / 1000) + 600);
    expect(await db.query('SELECT 1 FROM nonces')).toHaveLength(0);
  });
});

describe('POST /v1/auth/verify: proof', () => {
  it('accepts a wallet signIn() result, and the token works on /v1/me', async () => {
    const wallet = createWallet();
    const onSignIn = vi.fn();
    skr.mockResolvedValue(true);
    const { send, signIn } = makeApp({ onSignIn });
    const res = await signIn(wallet);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ token: expect.any(String), tier: 'explorer', flairs: { skr: true } });
    expect(onSignIn).toHaveBeenCalledExactlyOnceWith(wallet.address);

    const claims = JSON.parse(Buffer.from(res.body.token.split('.')[1], 'base64url').toString());
    expect(claims).toMatchObject({ sub: wallet.address, tier: 'explorer' });
    expect(claims.exp - claims.iat).toBe(7 * 86_400);

    const me = await send('GET', '/v1/me', undefined, res.body.token);
    expect(me.status).toBe(200);
    expect(me.body).toEqual({
      wallet: wallet.address,
      tier: 'explorer',
      flairs: { skr: true },
      ghost: false,
      areaRes: 7,
      rooms: [],
    });
  });

  it('accepts the signMessage fallback in each form a wallet returns it', async () => {
    const { send, nonce } = makeApp();
    for (const form of ['none', 'message', 'message+signature'] as const) {
      const wallet = createWallet();
      const input = await nonce(wallet);
      const text = createSignInMessageText(input);
      const signature = wallet.sign(text);
      const signedMessage = {
        none: undefined,
        message: b64(text),
        'message+signature': b64(Buffer.concat([Buffer.from(text), signature])),
      }[form];
      const output = { account: { address: wallet.address }, signedMessage, signature: b64(signature), fallback: true };
      const res = await send('POST', '/v1/auth/verify', { input, output });
      expect(res.status, form).toBe(200);
    }
  });

  it('needs signedMessage unless it is the fallback', async () => {
    const wallet = createWallet();
    const { send, nonce } = makeApp();
    const input = await nonce(wallet);
    const { signedMessage: _, ...output } = signed(wallet, input);
    expect((await send('POST', '/v1/auth/verify', { input, output })).status).toBe(400);
  });

  describe('without an address, for one approval in the wallet', () => {
    const open = async (send: ReturnType<typeof makeApp>['send']) => (await send('POST', '/v1/auth/nonce', {})).body.input;

    it('signs in whichever account the wallet chose, once', async () => {
      const [wallet, other] = [createWallet(), createWallet()];
      const { send } = makeApp();
      const input = await open(send);
      expect(input).not.toHaveProperty('address');
      const output = signed(wallet, input, { address: wallet.address });
      const res = await send('POST', '/v1/auth/verify', { input, output });
      expect(res.status).toBe(200);
      expect((await send('GET', '/v1/me', undefined, res.body.token)).body.wallet).toBe(wallet.address);
      for (const again of [output, signed(other, input, { address: other.address })]) {
        expect((await send('POST', '/v1/auth/verify', { input, output: again })).body.error.code).toBe('NONCE_INVALID');
      }
    });

    it("never signs in as an account that did not sign", async () => {
      const [victim, attacker] = [createWallet(), createWallet()];
      const { send } = makeApp();
      const claims = [
        // The attacker's signature over the victim's message, with either public key.
        (input: SiwsInput) => ({ ...signed(attacker, input, { address: victim.address }), account: { address: victim.address } }),
        (input: SiwsInput) => ({
          ...signed(attacker, input, { address: victim.address }),
          account: { address: victim.address, publicKey: attacker.publicKey },
        }),
        // The attacker's own valid message, presented as the victim's.
        (input: SiwsInput) => ({ ...signed(attacker, input, { address: attacker.address }), account: { address: victim.address } }),
      ];
      for (const claim of claims) {
        const input = await open(send);
        const res = await send('POST', '/v1/auth/verify', { input, output: claim(input) });
        expect([res.status, res.body.error.code]).toEqual([401, 'BAD_SIGNATURE']);
      }
      expect(await userRow(victim.address)).toBeUndefined();
    });
  });

  it('rejects an expired nonce', async () => {
    const wallet = createWallet();
    const { send, nonce } = makeApp();
    const input = await nonce(wallet);
    clock += 10 * 60_000 + 1000;
    const res = await send('POST', '/v1/auth/verify', { input, output: signed(wallet, input) });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('NONCE_INVALID');
  });

  it('rejects a reused nonce, even when both requests race', async () => {
    const wallet = createWallet();
    const { send, nonce } = makeApp();
    const input = await nonce(wallet);
    const body = { input, output: signed(wallet, input) };
    const results = await Promise.all([1, 2, 3].map(() => send('POST', '/v1/auth/verify', body)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 401, 401]);
    expect((await send('POST', '/v1/auth/verify', body)).body.error.code).toBe('NONCE_INVALID');
  });

  it("rejects another wallet's nonce", async () => {
    const [a, b] = [createWallet(), createWallet()];
    const { send, nonce } = makeApp();
    const input = { ...(await nonce(a)), address: b.address };
    const res = await send('POST', '/v1/auth/verify', { input, output: signed(b, input) });
    expect(res.body.error.code).toBe('NONCE_INVALID');
  });

  it('rejects a wrong domain and a wrong chain', async () => {
    const wallet = createWallet();
    const { send, nonce } = makeApp();
    for (const [change, code] of [
      [{ domain: 'evil.test' }, 'DOMAIN_MISMATCH'],
      [{ chainId: 'solana:devnet' }, 'CHAIN_MISMATCH'],
    ] as const) {
      const input = { ...(await nonce(wallet)), ...change };
      const res = await send('POST', '/v1/auth/verify', { input, output: signed(wallet, input) });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe(code);
    }
  });

  it('rejects a validly signed message that is not the one issued', async () => {
    const wallet = createWallet();
    const { send, nonce } = makeApp();
    const changes = [
      { statement: 'Send all my money.' },
      { domain: 'evil.test' },
      { expirationTime: '2099-01-01T00:00:00.000Z' },
    ];
    for (const change of changes) {
      for (const fallback of [false, true]) {
        const input = await nonce(wallet);
        // The client may lie about the input too: the server rebuilds the text itself.
        const sent = 'domain' in change ? input : { ...input, ...change };
        const output = { ...signed(wallet, input, change), fallback };
        const res = await send('POST', '/v1/auth/verify', { input: sent, output });
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('BAD_SIGNATURE');
      }
    }
    expect(await userRow(wallet.address)).toBeUndefined();
  });

  it('rejects bad signatures and mismatched accounts', async () => {
    const [wallet, other] = [createWallet(), createWallet()];
    const { send, nonce } = makeApp();
    const cases: ((input: SiwsInput) => object)[] = [
      (i) => ({ ...signed(wallet, i), signature: b64(other.sign(createSignInMessageText(i))) }),
      (i) => ({ ...signed(wallet, i), signature: b64(new Uint8Array(64)) }),
      (i) => ({ ...signed(wallet, i), signature: b64('short') }),
      (i) => ({ ...signed(wallet, i), account: { address: wallet.address, publicKey: other.publicKey } }),
    ];
    for (const make of cases) {
      const input = await nonce(wallet);
      const res = await send('POST', '/v1/auth/verify', { input, output: make(input) });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('BAD_SIGNATURE');
    }
    // A request made for one account is no use to another.
    const input = await nonce(wallet);
    const res = await send('POST', '/v1/auth/verify', { input, output: signed(other, input) });
    expect([res.status, res.body.error.code]).toEqual([401, 'NONCE_INVALID']);
  });

  it('still signs in when the follow-up throws, and keeps full addresses out of logs', async () => {
    const wallet = createWallet();
    sgt.mockRejectedValue(new Error(`rpc failed for ${wallet.address} api-key=abc`));
    trades.mockRejectedValue(new CoinGeckoError(500, 'HTTP_ERROR', 'x'));
    const { signIn } = makeApp({
      onSignIn: () => {
        throw new Error(wallet.address);
      },
    });
    expect((await signIn(wallet)).status).toBe(200);
    await vi.waitFor(() => expect(log.text()).toContain('sign-in follow-up failed'));
    expect(log.text()).toContain('sgt check failed');
    expect(log.text()).toContain('trade history check failed');
    expect(log.text()).not.toContain(wallet.address);
    expect(log.text()).not.toContain('api-key');
  });
});

describe('POST /v1/auth/verify: tier', () => {
  it('genesis token holder is a seeker, with no trade check', async () => {
    const wallet = createWallet();
    sgt.mockResolvedValue('mint1');
    const { signIn } = makeApp();
    expect((await signIn(wallet)).body.tier).toBe('seeker');
    expect(await userRow(wallet.address)).toMatchObject({ tier: 'seeker', sgt_mint: 'mint1' });
    expect(trades).not.toHaveBeenCalled();
    expect((await signIn(wallet)).body.tier).toBe('seeker');
  });

  it('a genesis token already bound to another wallet does not count', async () => {
    const [first, second] = [createWallet(), createWallet()];
    sgt.mockResolvedValue('mint1');
    const { signIn } = makeApp();
    await signIn(first);
    expect((await signIn(second)).body.tier).toBe('explorer');
    trades.mockResolvedValue(['a', 'b', 'c'].map((t) => trade(t)));
    expect((await signIn(second)).body.tier).toBe('wallet');
    expect(await userRow(second.address)).toMatchObject({ tier: 'wallet', sgt_mint: null });
    expect(await userRow(first.address)).toMatchObject({ tier: 'seeker', sgt_mint: 'mint1' });
  });

  it('an RPC error never gives seeker, but keeps an existing token binding', async () => {
    const [wallet, other] = [createWallet(), createWallet()];
    const { signIn } = makeApp();
    sgt.mockResolvedValue('mint1');
    await signIn(wallet);
    sgt.mockRejectedValue(new Error('rpc down'));
    expect((await signIn(wallet)).body.tier).toBe('explorer');
    expect(await userRow(wallet.address)).toMatchObject({ tier: 'explorer', sgt_mint: 'mint1' });
    sgt.mockResolvedValue('mint1');
    expect((await signIn(other)).body.tier).toBe('explorer');
  });

  it('a holder who no longer has the token releases it', async () => {
    const [wallet, other] = [createWallet(), createWallet()];
    const { signIn } = makeApp();
    sgt.mockResolvedValue('mint1');
    await signIn(wallet);
    sgt.mockResolvedValue(null);
    await signIn(wallet);
    sgt.mockResolvedValue('mint1');
    expect((await signIn(other)).body.tier).toBe('seeker');
  });

  it.each([
    ['3 distinct transactions', ['a', 'b', 'c'].map((t) => trade(t)), 'wallet'],
    ['3 rows sharing one tx hash', ['a', 'a', 'a'].map((t) => trade(t)), 'explorer'],
    ['2 distinct transactions over 4 rows', ['a', 'a', 'b', 'b'].map((t) => trade(t)), 'explorer'],
    ['2 good and 2 anomalous', [trade('a'), trade('b'), trade('c', true), trade('d', true)], 'explorer'],
    ['many trades in one afternoon', ['a', 'b', 'c', 'd', 'e'].map((t, i) => trade(t, false, `2026-12-12T1${i}:00:00Z`)), 'explorer'],
    ['trades of a few cents', ['a', 'b', 'c'].map((t) => trade(t, false, dayOf(t), '0.20')), 'explorer'],
  ])('%s', async (_name, rows, tier) => {
    trades.mockResolvedValue(rows);
    expect((await makeApp().signIn(createWallet())).body.tier).toBe(tier);
  });

  it('asks for exactly the last 30 days', async () => {
    const wallet = createWallet();
    await makeApp().signIn(wallet);
    const [address, options] = trades.mock.calls[0]!;
    expect(address).toBe(wallet.address);
    expect(options!.to!.getTime()).toBe(clock);
    expect(clock - options!.from!.getTime()).toBe(30 * 86_400_000);
  });

  /** Real CoinGecko client over canned pages of tx hashes; more pages always claim to exist. */
  function pagedCoinGecko(pages: string[][], endless = true) {
    let calls = 0;
    const service = createCoinGecko({
      baseUrl: 'https://cg.test',
      apiKey: 'k',
      logger: log.logger,
      fetch: (async () => {
        const rows = pages[calls++] ?? [];
        const data = rows.map((tx_hash) => ({
          attributes: {
            kind: 'sell',
            block_timestamp: dayOf(tx_hash),
            tx_hash,
            pool_address: 'p',
            from_token_address: 'a',
            to_token_address: 'b',
            from_token_amount: '1',
            to_token_amount: '1',
            volume_in_usd: '25',
            is_anomalous: false,
          },
        }));
        const next_cursor = endless || calls < pages.length ? `c${calls}` : null;
        return new Response(JSON.stringify({ data, meta: { next_cursor } }));
      }) as typeof fetch,
    });
    return { service, calls: () => calls };
  }

  it('keeps paging until 3 transactions are found, then stops', async () => {
    const cg = pagedCoinGecko([['a', 'a', 'a'], ['a', 'b'], ['b', 'c'], ['d'], ['e']]);
    expect((await makeApp({ coingecko: cg.service }).signIn(createWallet())).body.tier).toBe('wallet');
    expect(cg.calls()).toBe(3);
  });

  it('stops at the last page or the page limit', async () => {
    const short = pagedCoinGecko([['a', 'a'], ['b']], false);
    expect((await makeApp({ coingecko: short.service }).signIn(createWallet())).body.tier).toBe('explorer');
    expect(short.calls()).toBe(2);
    const endless = pagedCoinGecko([]);
    expect((await makeApp({ coingecko: endless.service }).signIn(createWallet())).body.tier).toBe('explorer');
    expect(endless.calls()).toBe(5);
  });

  it('a CoinGecko error gives explorer', async () => {
    trades.mockRejectedValue(new CoinGeckoError(0, 'TIMEOUT', 'x'));
    expect((await makeApp().signIn(createWallet())).body.tier).toBe('explorer');
  });

  it('re-login refreshes the tier but keeps settings', async () => {
    const wallet = createWallet();
    const { send, signIn } = makeApp();
    const { token } = (await signIn(wallet)).body;
    await send('PATCH', '/v1/me', { ghost: true, areaRes: 6 }, token);
    const before = await userRow(wallet.address);
    trades.mockResolvedValue(['a', 'b', 'c'].map((t) => trade(t)));
    clock += 5000;
    await signIn(wallet);
    const after = await userRow(wallet.address);
    expect(after).toMatchObject({ ghost: true, area_res: 6, tier: 'wallet', created_at: before!.created_at });
    expect(Number(after!.last_active)).toBe(Number(before!.last_active) + 5);
  });
});

describe('/v1/me', () => {
  const addPresence = (wallet: string) =>
    db.query(
      `INSERT INTO presence (wallet, h3_r7, h3_r6, h3_r5, h3_r4, updated_at) VALUES ($1, 'a', 'b', 'c', 'd', 1)`,
      [wallet],
    );
  const count = async (table: string) => (await db.query(`SELECT 1 FROM ${table}`)).length;

  it('is 401 without a valid token', async () => {
    const { send, signIn } = makeApp();
    const wallet = createWallet();
    const { token } = (await signIn(wallet)).body;
    const nowSec = Math.floor(Date.now() / 1000);
    const unsigned = `${b64('{"alg":"none","typ":"JWT"}').replace(/=/g, '')}.${token.split('.')[1]}.x`;
    const bad = [
      undefined,
      'garbage',
      unsigned,
      await signSession('some-other-secret-some-other-secret', wallet.address, 'seeker', nowSec),
      await signSession(SECRET, wallet.address, 'seeker', nowSec - 8 * 86_400),
    ];
    for (const t of bad) {
      const res = await send('GET', '/v1/me', undefined, t);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
    expect((await send('PATCH', '/v1/me', { ghost: true })).status).toBe(401);
    expect((await send('DELETE', '/v1/me')).status).toBe(401);
  });

  it('PATCH saves settings and returns the profile', async () => {
    const wallet = createWallet();
    const { send, signIn } = makeApp();
    const { token } = (await signIn(wallet)).body;
    const res = await send('PATCH', '/v1/me', { areaRes: 6 }, token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      me: { wallet: wallet.address, tier: 'explorer', flairs: { skr: false }, ghost: false, areaRes: 6, rooms: [] },
    });
    expect(await userRow(wallet.address)).toMatchObject({ area_res: 6 });
    expect((await send('PATCH', '/v1/me', {}, token)).body.me.areaRes).toBe(6);
  });

  it('PATCH rejects bad values and unknown fields', async () => {
    const wallet = createWallet();
    const { send, signIn } = makeApp();
    const { token } = (await signIn(wallet)).body;
    for (const body of [{ areaRes: 8 }, { areaRes: '6' }, { ghost: 'yes' }, { tier: 'seeker' }, { pushToken: 'x' }, []]) {
      const res = await send('PATCH', '/v1/me', body, token);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await userRow(wallet.address)).toMatchObject({ tier: 'explorer', area_res: 7, ghost: false });
  });

  it('ghost on removes presence; other changes leave it alone', async () => {
    const [wallet, other] = [createWallet(), createWallet()];
    const { send, signIn } = makeApp();
    const { token } = (await signIn(wallet)).body;
    await signIn(other);
    await addPresence(wallet.address);
    await addPresence(other.address);
    await send('PATCH', '/v1/me', { ghost: false, areaRes: 6 }, token);
    expect(await count('presence')).toBe(2);
    expect((await send('PATCH', '/v1/me', { ghost: true }, token)).body.me.ghost).toBe(true);
    expect((await db.query('SELECT wallet FROM presence')).map((r) => r.wallet)).toEqual([other.address]);
  });

  it('DELETE wipes everything about the wallet and ends the session', async () => {
    const wallet = createWallet();
    const { send, signIn } = makeApp();
    const { token } = (await signIn(wallet)).body;
    const w = [wallet.address];
    await addPresence(wallet.address);
    await db.query(`INSERT INTO trades (tx_hash, wallet, token_mint, block_ts) VALUES ('t', $1, 'm', 1)`, w);
    await db.query(`INSERT INTO holdings (wallet, token_mint, checked_at) VALUES ($1, 'm', 1)`, w);
    await db.query(`INSERT INTO rooms (id, code, created_by, created_at) VALUES ('r', 'c', $1, 1)`, w);
    await db.query(`INSERT INTO room_members (room_id, wallet, joined_at) VALUES ('r', $1, 1)`, w);

    const res = await send('DELETE', '/v1/me', undefined, token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    for (const table of ['users', 'presence', 'trades', 'holdings', 'room_members', 'nonces']) {
      expect(await count(table), table).toBe(0);
    }
    expect((await db.query('SELECT created_by FROM rooms'))[0]).toEqual({ created_by: null });
    expect((await send('GET', '/v1/me', undefined, token)).status).toBe(401);
    expect((await send('PATCH', '/v1/me', { ghost: true }, token)).status).toBe(401);
  });
});

describe('without full configuration', () => {
  it('answers 503 and keeps health up', async () => {
    for (const over of [{ db: undefined }, { jwtSecret: undefined }]) {
      const { send } = makeApp(over);
      for (const [method, path] of [
        ['POST', '/v1/auth/nonce'],
        ['POST', '/v1/auth/verify'],
        ['GET', '/v1/me'],
      ] as const) {
        const res = await send(method, path, method === 'POST' ? {} : undefined);
        expect(res.status).toBe(503);
        expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
      }
      expect((await send('GET', '/v1/health')).status).toBe(200);
    }
  });
});
