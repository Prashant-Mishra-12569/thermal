import { randomBytes } from 'node:crypto';
import { address as toAddress, getAddressEncoder } from '@solana/kit';
import { createSignInMessage, verifyMessageSignature } from '@solana/wallet-standard-util';

export const CHAIN_ID = 'solana:mainnet';
export const NONCE_TTL_SEC = 10 * 60;
const STATEMENT = "Sign in to Thermal. It's free and doesn't move any money.";
const SIGNATURE_BYTES = 64;

export interface SiwsInput {
  domain: string;
  address: string;
  statement: string;
  uri: string;
  version: string;
  chainId: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}

export interface NewNonce {
  nonce: string;
  /** Null when the wallet will fill in its own address. */
  address: string | null;
  /** Unix seconds. */
  issuedAt: number;
  expiresAt: number;
}

/** A used nonce, with the address that signed in. */
export interface IssuedNonce extends NewNonce {
  address: string;
}

export const createNonce = () => randomBytes(16).toString('hex');

/** The sign-in input for a stored nonce. Same row in, same input out, so verify never trusts the client's copy. */
export function buildSignInInput(domain: string, row: IssuedNonce): SiwsInput;
export function buildSignInInput(domain: string, row: NewNonce): Omit<SiwsInput, 'address'> & { address?: string };
export function buildSignInInput(domain: string, row: NewNonce) {
  return {
    domain,
    ...(row.address === null ? {} : { address: row.address }),
    statement: STATEMENT,
    uri: `https://${domain}`,
    version: '1',
    chainId: CHAIN_ID,
    nonce: row.nonce,
    issuedAt: new Date(row.issuedAt * 1000).toISOString(),
    expirationTime: new Date(row.expiresAt * 1000).toISOString(),
  };
}

export interface SignedOutput {
  account: { address: string; publicKey?: string | undefined };
  signedMessage?: string | undefined;
  signature: string;
  fallback?: boolean | undefined;
}

const fromBase64 = (value: string) => new Uint8Array(Buffer.from(value, 'base64'));

/** True when `output` (base64 fields) is this wallet's signature over exactly the message we issued. */
export function verifySignedInput(issued: SiwsInput, output: SignedOutput): boolean {
  if (output.account.address !== issued.address) return false;
  const publicKey = new Uint8Array(getAddressEncoder().encode(toAddress(issued.address)));
  if (output.account.publicKey !== undefined && !Buffer.from(publicKey).equals(fromBase64(output.account.publicKey))) {
    return false;
  }
  const signature = fromBase64(output.signature);
  if (signature.length !== SIGNATURE_BYTES) return false;

  const message = createSignInMessage(issued);
  // Only the signMessage fallback may leave signedMessage out.
  if (output.signedMessage === undefined && !output.fallback) return false;
  let signedMessage: Uint8Array = output.signedMessage === undefined ? message : fromBase64(output.signedMessage);
  // Wallet signMessages() returns the message with its 64-byte signature appended.
  if (output.fallback && signedMessage.length === message.length + SIGNATURE_BYTES) {
    signedMessage = signedMessage.slice(0, message.length);
  }
  return verifyMessageSignature({ message, signedMessage, signature, publicKey });
}
