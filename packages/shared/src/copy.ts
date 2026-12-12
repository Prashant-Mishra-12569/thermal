/** Every user-facing string used by this package. */
export const COPY = {
  trend: { up: 'Heating up', down: 'Cooling down' },

  verdict: { healthy: 'Looks healthy', careful: 'Be careful', red: 'Red flags' },

  safety: {
    footer: 'Our quick checks, not financial advice. Data by CoinGecko & GeckoTerminal.',
    someUnavailable: 'Some checks unavailable',
    canSell: 'You can sell it (not a honeypot)',
    honeypot: 'Looks like a honeypot, you may not be able to sell',
    testSale: (usd: string, back: string) => `You can sell it: ${usd} would get you about ${back} back now`,
    sellLoses: (usd: string, back: string) => `Selling loses a lot: ${usd} would get you only about ${back} back`,
    noBuyer: "We couldn't find a way to sell it right now",
    untradeable: "This token can't be moved freely, so you may not be able to sell",
    canTakeBack: 'The creator can take this token out of your wallet',
    transferHook: 'Extra code runs every time this token moves',
    transferFee: (pct: string) => `${pct} is taken every time this token moves`,
    mintLocked: 'No one can print more',
    mintOpen: 'The creator can still print more',
    freezeNone: "Can't be frozen",
    freezeOpen: 'Your tokens could be frozen',
    topHolders: (pct: string) => `The biggest wallets hold ${pct}`,
    holderSplit: (wallets: string, vaults: string) =>
      `The biggest wallets hold ${wallets}. Another ${vaults} sits in staking, locked or team vaults`,
    liquidity: (usd: string) => `${usd} available to trade`,
    liquidityLow: (usd: string) => `Only ${usd} available to trade`,
    age: (ago: string) => `Started trading ${ago}`,
    gtScore: (score: number) => `GeckoTerminal score: ${score} out of 100`,
    pullNone: 'No big liquidity pulls in the last 24 h',
    pullSome: 'Some liquidity was pulled recently',
    pullBig: 'Liquidity was pulled recently',
    creatorShare: (pct: string) => `The creator holds ${pct}`,
    tradingNormal: 'Trading looks normal',
    tradingSomeUnusual: 'Some of the trading looks unusual',
    tradingUnusual: 'A lot of the trading looks unusual',
    steady: 'No wild price moves today',
    jumped: (pct: string) => `The price jumped ${pct} in a day, and can fall as fast`,
    fell: (pct: string) => `The price fell ${pct} in a day`,
  },

  buy: {
    hold: (usd: string) => `Hold to buy ${usd}`,
    anyway: 'Buy anyway',
    redWarning: 'This token has red flags. Hold for 2 seconds to buy anyway.',
  },

  noValue: '–',
} as const;
