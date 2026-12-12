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

/** Base and stable tokens: receiving one is not a "buy". */
export const EXCLUDED_BUY_MINTS: ReadonlySet<string> = new Set([
  WSOL_MINT,
  NATIVE_SOL_ADDRESS,
  USDC_MINT,
  USDT_MINT,
  PYUSD_MINT,
]);

export function isExcludedMint(mint: string): boolean {
  return EXCLUDED_BUY_MINTS.has(mint);
}
