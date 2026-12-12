/** Every user-facing string used by this package. */
export const COPY = {
  trend: { up: 'Heating up', down: 'Cooling down' },

  verdict: { healthy: 'Looks healthy', careful: 'Be careful', red: 'Red flags' },

  safety: {
    footer: 'Our quick checks, not financial advice. Data by CoinGecko & GeckoTerminal.',
    someUnavailable: 'Some checks unavailable',
    canSell: 'You can sell it (not a honeypot)',
    sellUnknown: "Couldn't check selling",
    honeypot: 'Looks like a honeypot, you may not be able to sell',
    mintLocked: 'No one can print more',
    mintOpen: 'The creator can still print more',
    freezeNone: "Can't be frozen",
    freezeOpen: 'Your tokens could be frozen',
    topHolders: (pct: string) => `Top 10 wallets hold ${pct}`,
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
  },

  buy: {
    hold: (usd: string) => `Hold to buy ${usd}`,
    anyway: 'Buy anyway',
    redWarning: 'This token has red flags. Hold for 2 seconds to buy anyway.',
  },

  noValue: '–',
} as const;
