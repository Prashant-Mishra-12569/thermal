import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token';
import { address as toAddress, createSolanaRpc } from '@solana/kit';
import type { Logger } from '../lib/logger.js';

export const SKR_MINT = toAddress('SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3');
const TIMEOUT_MS = 8_000;

export interface SolanaService {
  /** First Seeker Genesis Token mint held by the wallet, or null. Throws when the RPC fails. */
  checkSeekerGenesisToken(address: string): Promise<string | null>;
  /** True with a positive SKR balance. Any failure counts as false. */
  holdsSkr(address: string): Promise<boolean>;
}

export interface SolanaOptions {
  rpcUrl: string | undefined;
  logger: Logger;
  timeoutMs?: number;
}

export function createSolana({ rpcUrl, logger, timeoutMs = TIMEOUT_MS }: SolanaOptions): SolanaService {
  const getRpc = () => {
    if (!rpcUrl) throw new Error('HELIUS_RPC_URL is not set');
    return createSolanaRpc(rpcUrl);
  };

  return {
    async checkSeekerGenesisToken(address) {
      const tokens = await getSeekerGenesisTokens(getRpc(), toAddress(address), {
        abortSignal: AbortSignal.timeout(timeoutMs),
      });
      return tokens[0]?.mint ?? null;
    },

    async holdsSkr(address) {
      try {
        const { value } = await getRpc()
          .getTokenAccountsByOwner(
            toAddress(address),
            { mint: SKR_MINT },
            { commitment: 'confirmed', encoding: 'jsonParsed' },
          )
          .send({ abortSignal: AbortSignal.timeout(timeoutMs) });
        return value.some(({ account }) => BigInt(account.data.parsed.info.tokenAmount.amount) > 0n);
      } catch (err) {
        // Name only: RPC error messages may include the keyed URL.
        logger.warn('skr check failed', { name: err instanceof Error ? err.name : 'unknown' });
        return false;
      }
    },
  };
}
