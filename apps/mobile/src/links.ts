const SOLSCAN = 'https://solscan.io'
const SITE = 'https://getthermal.pages.dev'

export const links = {
  site: SITE,
  privacy: `${SITE}/privacy`,
  terms: `${SITE}/terms`,
  coin: (mint: string) => `${SITE}/?coin=${mint}`,
  coingecko: 'https://www.coingecko.com',
  coingeckoApi: 'https://www.coingecko.com/en/api/',
  phantom: 'https://play.google.com/store/apps/details?id=app.phantom',
  solscanTx: (signature: string) => `${SOLSCAN}/tx/${signature}`,
} as const
