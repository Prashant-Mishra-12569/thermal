export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
/** Native SOL as some APIs write it. */
export const NATIVE_SOL_ADDRESS = '11111111111111111111111111111111';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
export const PYUSD_MINT = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';
export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';

export const SOL_DECIMALS = 9;
export const USDC_DECIMALS = 6;
/** Read from the mint account on mainnet, slot 480475455. */
export const SKR_DECIMALS = 6;

/** Money and parked SOL: receiving one is not a "buy". `isParked` finds the ones that are not listed here. */
export const EXCLUDED_BUY_MINTS: ReadonlySet<string> = new Set([
  WSOL_MINT,
  NATIVE_SOL_ADDRESS,
  USDC_MINT,
  USDT_MINT,
  PYUSD_MINT,
  'JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD', // JupUSD
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', // USD1
  '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH', // USDG
  'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH', // CASH
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', // JitoSOL
  'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v', // JupSOL
  'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', // mSOL
  'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1', // bSOL
  '5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm', // INF
]);

export function isExcludedMint(mint: string): boolean {
  return EXCLUDED_BUY_MINTS.has(mint);
}

export interface ParkedInput {
  symbol: string | null;
  /** USD. */
  price: number | null;
  /** Percent. */
  change24h: number | null;
}

/**
 * New dollar tokens and staked SOL appear all the time. They give themselves away by their price: a dollar that
 * hardly moves, or a name ending in SOL that is worth a little more than SOL.
 */
export function isParked({ symbol, price, change24h }: ParkedInput, solPrice: number | null): boolean {
  if (price === null) return false;
  if (Math.abs(price - 1) <= 0.02 && change24h !== null && Math.abs(change24h) < 1) return true;
  if (solPrice === null || !symbol || !/[a-z0-9]SOL$/i.test(symbol)) return false;
  return price >= solPrice * 0.98 && price <= solPrice * 1.8;
}
