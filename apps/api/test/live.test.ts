import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { loadDotEnv } from '../src/env.js';
import { silentLogger } from '../src/lib/logger.js';
import { createCoinGecko } from '../src/services/coingecko.js';
import { createChain } from '../src/services/chain.js';
import { createJupiter } from '../src/services/jupiter.js';
import { createMarket } from '../src/services/market.js';
import { createPayPrices } from '../src/services/pay.js';
import { createSolana } from '../src/services/solana.js';
import { createSwap } from '../src/services/swap.js';
import { createTokens } from '../src/services/token.js';
import { createWallet } from './helpers/wallet.js';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const EXCHANGE_WALLET = '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9';

// Opt-in: RUN_LIVE=1 with HELIUS_RPC_URL and COINGECKO_API_KEY (JUPITER_API_KEY optional) in .env or the environment.
// LIVE_WALLET (optional) is an active public wallet, to check that real rows parse.
describe.skipIf(process.env.RUN_LIVE !== '1')('live services', () => {
  loadDotEnv();
  const config = loadConfig();
  const address = process.env.LIVE_WALLET || createWallet().address;

  it('a random wallet has no genesis token', async () => {
    const solana = createSolana({ rpcUrl: config.HELIUS_RPC_URL, logger: silentLogger });
    expect(await solana.checkSeekerGenesisToken(createWallet().address)).toBeNull();
  });

  const coingecko = createCoinGecko({ baseUrl: config.CG_BASE, apiKey: config.COINGECKO_API_KEY, logger: silentLogger });
  const chain = createChain({ rpcUrl: config.HELIUS_RPC_URL, logger: silentLogger });
  const now = Date.now;

  it('wallet trades parse', async () => {
    const to = new Date();
    const from = new Date(to.getTime() - 30 * 86_400_000);
    const trades = await coingecko.getWalletTrades(address, { from, to, maxPages: 1 });
    expect(Array.isArray(trades)).toBe(true);
    if (process.env.LIVE_WALLET) expect(trades.length).toBeGreaterThan(0);
  });

  it('a real token bundle has all its parts', async () => {
    const heat = { token: async () => ({ buyers: null, trend: null, area: 'all' as const }), crowd: async () => null };
    const jupiter = createJupiter({ apiKey: config.JUPITER_API_KEY, logger: silentLogger });
    const tokens = createTokens({ coingecko, market: createMarket({ coingecko }), heat, chain, jupiter, now });
    const bundle = await tokens.bundle(BONK, { scope: 'all' }, '24h');
    expect(bundle).toMatchObject({ token: { symbol: expect.stringMatching(/bonk/i), decimals: 5 }, stale: false });
    expect(bundle!.token.price).toBeGreaterThan(0);
    expect(bundle!.chart!.length).toBeGreaterThan(12);
    expect(bundle!.pool).not.toBeNull();
    expect(bundle!.safety.checks.length).toBeGreaterThanOrEqual(8);
    expect(bundle!.safety.checks.find((c) => c.id === 'honeypot')?.text).toMatch(/^You can sell it: \$10/);
    expect(bundle!.safety.checks.find((c) => c.id === 'top_holders')?.text).toMatch(/biggest wallets hold/);
    expect(await tokens.bundle(createWallet().address, { scope: 'all' }, '24h')).toBeNull();
  }, 60_000);

  // Quotes only: nothing is signed or sent. The wallets are a public exchange wallet and an empty new one.
  it('quotes a buy, with and without funds', async () => {
    const jupiter = createJupiter({ apiKey: config.JUPITER_API_KEY, logger: silentLogger });
    const swap = createSwap({ jupiter, chain, prices: createPayPrices({ coingecko, now }), logger: silentLogger, now });
    const funded = await swap.order(EXCHANGE_WALLET, { payWith: 'SOL', outputMint: BONK, usd: 10 });
    expect(funded).toMatchObject({ in: { symbol: 'SOL' }, problem: null });
    expect(funded.transaction).toBeTruthy();
    expect(Number(funded.out.amount)).toBeGreaterThan(0);
    expect(funded.expiresAt! - now() / 1000).toBeGreaterThan(20);
    const empty = await swap.order(createWallet().address, { payWith: 'USDC', outputMint: BONK, usd: 10 });
    expect(empty).toMatchObject({ transaction: null, problem: { code: 'NOT_ENOUGH_FUNDS' } });
    expect(Number(empty.out.amount)).toBeGreaterThan(0);
  }, 60_000);
});
