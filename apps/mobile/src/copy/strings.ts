/** Every word the app shows. Voice: warm, short, human, honest. No hype, no blame. */
export const copy = {
  common: {
    continue: 'Continue',
    skip: 'Skip',
    tryAgain: 'Try again',
    loading: 'Loading',
  },

  onboarding: {
    // `emphasis` is set in italics.
    slides: [
      {
        lead: 'Feel the heat',
        emphasis: 'around you.',
        body: 'See what people near you are buying, live, on a calm map.',
      },
      {
        lead: 'Real people.',
        emphasis: 'Real buys.',
        body: 'Only verified wallets light up the map. No bots, no paid shills.',
      },
      {
        lead: 'Your spot',
        emphasis: 'stays yours.',
        body: 'We only know your rough area (about 5 km²). Never your address, never your wallet.',
      },
    ],
  },

  location: {
    title: "Show me what's hot nearby",
    body: 'Thermal uses your rough area, about the size of a neighbourhood, never your exact spot.',
    share: 'Share my rough area',
    finding: 'Finding your area…',
    unavailable: "We couldn't find your area. Turn on Location on your phone, or pick a city.",
    pickCity: 'Pick a city instead',
    denied: "No problem. Pick your city to look around. You won't appear on the map until you share your rough area.",
  },

  connect: {
    title: 'Connect your wallet',
    body: "You'll sign a short message to prove it's you. It's free and doesn't move any money.",
    button: 'Connect wallet',
    later: 'Look around first',
    getWallet: 'Get Phantom',
    legal: 'By continuing you agree to our Privacy Policy.',
  },

  city: {
    title: 'Pick a city',
    body: "You can look around. You won't appear on the map.",
  },

  signIn: {
    body: "Sign a short message to prove it's you. It's free and doesn't move any money.",
    waitingForWallet: 'Waiting for your wallet…',
    preparing: 'Getting your sign-in ready…',
    checking: 'Checking your signature…',
    cancelled: 'No worries, nothing was signed.',
    noWallet: 'No wallet app found. Install Phantom or Solflare, then come back.',
    accountChanged: 'Your wallet is on a different account now. Try again to sign in with it.',
    sessionClosed: 'Your wallet closed before it finished. Try again when you are ready.',
    noResponse: "Your wallet didn't answer. Open it once, then try again.",
    walletProblem: 'Your wallet could not sign the message. Try again, or use another wallet.',
  },

  welcome: {
    seeker: "You're a Verified Seeker ✦",
    wallet: "You're verified",
    explorer: "You're in as an Explorer",
    seekerBody: 'Your Seeker Genesis Token checks out. Your buys count in full on the map.',
    walletBody: 'Your trading history checks out. Your buys help light up the map.',
    explorerBody:
      "You can see everything. Make a few trades, or sign in from your Seeker, and you'll light up the map too.",
    showMap: 'Show me the map',
  },

  explorerTip:
    "You're in as an Explorer. Make a few trades, or sign in from your Seeker, and you'll light up the map too.",

  heat: {
    title: 'Hot near you',
    allSeekersTitle: 'What Seeker owners are buying',
    subtitle: (distance: string, window: string, people: number) =>
      `${distance} · last ${window} · ${people} ${people === 1 ? 'person' : 'people'}`,
    tokenRow: (buyers: number, holding: number) =>
      `${buyers} ${buyers === 1 ? 'buyer' : 'buyers'} · ${holding} still holding`,
    trend: { up: 'Heating up', down: 'Cooling down' },
    subtitleQuiet: (place: string, window: string) => `${place} · last ${window}`,
    near: '5 km',
    region: 'Your region, about 60 km',
    everywhere: 'Everywhere',
    windowLabel: { '1h': 'Last hour', '24h': 'Last 24 hours', '7d': 'Last 7 days' },
    stale: (ago: string) => `We can't reach Thermal. Showing what we saw ${ago}.`,
    inviteMessage: (url: string) => `Let's light up the map around us. Thermal: ${url}`,
    empty: {
      title: "It's quiet here… for now.",
      body: "You're one of the first on Thermal around here. Invite two friends and the map wakes up.",
      invite: 'Invite friends',
      seeAll: 'See All Seekers',
    },
    allEmpty: {
      title: 'Warming up.',
      body: 'A token shows here once at least 3 verified people have bought it.',
    },
    trending: 'Trending on Solana',
    trendingNote: 'Everyone on Solana, not just people near you.',
    buyers: (buyers: number) => `${buyers} buyers`,
    scope: { near: 'Near me', all: 'All Seekers' },
    footer: 'Heat from verified people. Market data by CoinGecko. On-chain data by GeckoTerminal.',
    source: 'Data: CoinGecko',
    shareArea: 'Share my rough area',
    signInToCount: 'Sign in to count on the map',
  },

  safety: {
    verdict: { healthy: 'Looks healthy', careful: 'Be careful', red: 'Red flags' },
    verdictLabel: (verdict: string) => `Safety check: ${verdict}`,
    footer: 'Our quick checks, not financial advice. Data by CoinGecko & GeckoTerminal.',
  },

  ghost: {
    on: "You're a ghost 👻 You can still look around, but you're not on the map.",
    toast: "Ghost mode on. You've left the map.",
  },

  buy: {
    loadingQuote: 'Getting the best price…',
    hold: (usd: string) => `Hold to buy ${usd}`,
    anyway: 'This token has red flags. Hold for 2 seconds to buy anyway.',
    success: (amount: string, symbol: string) => `Done. You now hold ${amount} ${symbol}.`,
    cancelled: 'No worries, nothing was sent.',
    lowSol: (sol: string) => `You need about ${sol} SOL more for this buy.`,
    lowSolQuote: "Here's the quote so you can see it.",
    priceMoved: "The price moved. Here's a fresh quote.",
  },

  rooms: {
    created: 'Your room is live. Share the code or tap a sticker to let people in.',
    /** The room name is set in bold. */
    joined: (room: string) => ({ lead: "You're in ", name: room, rest: ". Here's what the room is buying." }),
  },

  push: {
    spikeTitle: 'Heat spike near you 🔥',
    spikeBody: (people: number, symbol: string) => `${people} people bought ${symbol} in the last 30 min.`,
  },

  settings: {
    title: 'Settings',
    open: 'Open settings',
    ghost: 'Ghost mode',
    ghostBody: 'Leave the map at once. You can still look around.',
    signedOut: "You're looking around without a wallet.",
    disconnect: 'Disconnect wallet',
    deleteData: 'Delete my data',
    deleteYes: 'Yes, delete it',
    keep: 'Keep my data',
    privacy: 'Privacy policy',
    about: 'Market data provided by CoinGecko',
    changeCity: 'Change city',
    deleteConfirm:
      "This removes your check-ins, trades we've stored, rooms and alerts. Your wallet and tokens are not touched.",
  },

  states: {
    offline: (ago: string) => `You're offline. Showing what we saw ${ago}.`,
    marketSlow: (ago: string) => `Market data is a bit slow. Showing the last update from ${ago}.`,
    unknownError: 'Something went wrong on our side. Try again in a moment.',
  },

  errors: {
    unreachable: "We can't reach Thermal right now. Check your connection and try again.",
    timeout: 'That took too long. Try again in a moment.',
    signInAgain: 'Please sign in again.',
    signInExpired: 'That sign-in request expired. Please try again.',
    badSignature: "We couldn't check that signature. Please try again.",
    tooMany: 'That was a lot of tries. Wait a minute, then try again.',
    notFound: "We couldn't find that.",
    ghostMode: 'Turn off ghost mode to share your area.',
    notAvailable: "That isn't ready yet. Check back soon.",
  },
} as const
