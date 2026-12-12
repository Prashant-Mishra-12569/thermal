import { generateKeyPairSync, sign } from 'node:crypto';
import { address, getAddressDecoder } from '@solana/kit';

/** A fresh ed25519 keypair that signs like a wallet. */
export function createWallet() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const bytes = new Uint8Array(Buffer.from(publicKey.export({ format: 'jwk' }).x as string, 'base64url'));
  return {
    address: address(getAddressDecoder().decode(bytes)) as string,
    publicKey: Buffer.from(bytes).toString('base64'),
    sign: (message: string | Uint8Array): Buffer => sign(null, Buffer.from(message), privateKey),
  };
}

export type TestWallet = ReturnType<typeof createWallet>;
