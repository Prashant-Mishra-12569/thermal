/** Largest single buy, in USD. Enforced in the app and on the API. */
export const MAX_BUY_USD = 100;

/** Smallest single buy, in USD. Below this, network costs eat most of it. */
export const MIN_BUY_USD = 1;

/** Smallest buy that counts as a real choice, in USD. */
export const MIN_QUALIFYING_USD = 5;

/** A cell or token is shown only with at least this many distinct wallets. */
export const K_ANON = 3;

/**
 * And only when those people together are this hard to fake. A Seeker owner counts 1, because every Genesis Token
 * costs a phone. Other wallets count a half, so three cheap ones are not enough to light up a place or a token.
 */
export const MIN_TRUST = 2;

/**
 * A new wallet whose first SOL came from an exchange counts a quarter. Together such wallets add at most this much
 * to any place or token, so new wallets alone never light one up, however many there are.
 */
export const NEWCOMER_TRUST = 0.25;
export const MAX_NEWCOMER_TRUST = 1;

export class BuyLimitError extends Error {
  readonly code: 'invalid_amount' | 'over_cap';

  constructor(code: 'invalid_amount' | 'over_cap', message: string) {
    super(message);
    this.name = 'BuyLimitError';
    this.code = code;
  }
}

/** Throws BuyLimitError unless 0 < usd <= MAX_BUY_USD. */
export function assertBuyWithinCap(usd: number): void {
  if (!Number.isFinite(usd) || usd <= 0) {
    throw new BuyLimitError('invalid_amount', 'Buy amount must be more than $0');
  }
  if (usd > MAX_BUY_USD) {
    throw new BuyLimitError('over_cap', `Buy amount is over the $${MAX_BUY_USD} limit`);
  }
}
