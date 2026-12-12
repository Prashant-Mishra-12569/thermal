import { isAddress } from '@solana/kit';
import { z } from 'zod';

/** True for a base58 string that decodes to exactly 32 bytes. */
export function isSolanaAddress(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value) && isAddress(value);
}

/** Log-safe form: first4…last4. */
export function shortAddress(value: string): string {
  return value.length > 8 ? `${value.slice(0, 4)}…${value.slice(-4)}` : '…';
}

export const solanaAddress = z.string().refine(isSolanaAddress, 'must be a valid Solana address');
