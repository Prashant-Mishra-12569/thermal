import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { loadDotEnv } from '../src/env.js';
import { silentLogger } from '../src/lib/logger.js';
import { createCoinGecko } from '../src/services/coingecko.js';
import { createSolana } from '../src/services/solana.js';
import { createWallet } from './helpers/wallet.js';

// Opt-in: RUN_LIVE=1 with HELIUS_RPC_URL and COINGECKO_API_KEY in .env or the environment.
// LIVE_WALLET (optional) is an active public wallet, to check that real rows parse.
describe.skipIf(process.env.RUN_LIVE !== '1')('live services', () => {
  loadDotEnv();
  const config = loadConfig();
  const address = process.env.LIVE_WALLET || createWallet().address;

  it('a random wallet has no genesis token', async () => {
    const solana = createSolana({ rpcUrl: config.HELIUS_RPC_URL, logger: silentLogger });
    expect(await solana.checkSeekerGenesisToken(createWallet().address)).toBeNull();
  });

  it('wallet trades parse', async () => {
    const coingecko = createCoinGecko({
      baseUrl: config.CG_BASE,
      apiKey: config.COINGECKO_API_KEY,
      logger: silentLogger,
    });
    const to = new Date();
    const from = new Date(to.getTime() - 30 * 86_400_000);
    const trades = await coingecko.getWalletTrades(address, { from, to, maxPages: 1 });
    expect(Array.isArray(trades)).toBe(true);
    if (process.env.LIVE_WALLET) expect(trades.length).toBeGreaterThan(0);
  });
});
