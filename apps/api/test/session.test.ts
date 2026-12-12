import { Hono } from 'hono';
import { expect, it } from 'vitest';
import { optionalAuth, signSession, type OptionalAuthEnv } from '../src/lib/session.js';
import { createWallet } from './helpers/wallet.js';

it('optionalAuth sets the wallet for a good token and stays anonymous otherwise', async () => {
  const secret = 'unit-test-session-secret-0123456789';
  const wallet = createWallet().address;
  const app = new Hono<OptionalAuthEnv>();
  app.get('/', optionalAuth(secret), (c) => c.json({ signedIn: c.var.wallet === wallet }));
  const ask = async (authorization?: string) =>
    (await app.request('/', { headers: authorization ? { authorization } : {} })).json();
  const token = await signSession(secret, wallet, 'wallet', Math.floor(Date.now() / 1000));
  expect(await ask(`Bearer ${token}`)).toEqual({ signedIn: true });
  expect(await ask()).toEqual({ signedIn: false });
  expect(await ask('Bearer nope')).toEqual({ signedIn: false });
});
