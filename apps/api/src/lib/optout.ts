import { createHmac } from 'node:crypto';

/** Recognises a wallet that must not be sampled, without storing its address. Useless without the server's secret. */
export const optOutId = (secret: string, wallet: string): string =>
  createHmac('sha256', secret).update(`pulse-opt-out:${wallet}`).digest('hex');
