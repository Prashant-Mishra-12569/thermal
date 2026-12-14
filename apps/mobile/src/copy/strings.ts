const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

/** Every word the app shows. Voice: warm, short, human, honest. No hype, no blame. */
export const copy = {
  common: {
    continue: 'Continue',
    skip: 'Skip',
    tryAgain: 'Try again',
    loading: 'Loading',
    updated: (ago: string) => `Updated ${ago}`,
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
    notNow: 'Not now',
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
    holding: (holding: number | 'few') => `${holding} still holding`,
    trend: { up: 'Heating up', down: 'Cooling down' },
    subtitleQuiet: (place: string, window: string) => `${place} · last ${window}`,
    near: 'Around you',
    region: 'Your region, about 60 km',
    everywhere: 'Everywhere',
    windowLabel: { '1h': 'Last hour', '24h': 'Last 24 hours', '7d': 'Last 7 days' },
    stale: (ago: string) => `We can't reach Thermal. Showing what we saw ${ago}.`,
    inviteMessage: (url: string) => `Let's light up the map around us. Thermal: ${url}`,
    empty: {
      title: "It's quiet here… for now.",
      body: 'It takes three people to light up a place. Invite two friends and the map wakes up.',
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
    locate: { shared: 'Back to my area', city: (name: string) => `Back to ${name}`, none: 'Find my area' },
    nudge: {
      area: { title: 'Share my rough area', body: 'Only a rough area, never your exact spot.' },
      wallet: { title: 'Connect your wallet', body: 'So your buys count on the map too.' },
      alerts: { title: 'Get heat alerts', body: 'When people around you buy the same token.' },
    },
    noArea: "Share your rough area to see what's hot nearby.",
    /** Share to see: only people who count near them see what is bought there. */
    lock: {
      share: {
        title: 'Share your area to see it',
        body: 'Only people who share their rough area see what is bought near them.',
      },
      waiting: 'Finding your rough area…',
      ghost: {
        title: 'Ghost mode is on',
        body: 'Only people who share their rough area see what is bought near them.',
        action: 'Open settings',
      },
      notice: {
        title: 'Your buys count here too',
        body: 'Once you open the map, your buys count in your area for the next 24 hours, even if you turn on ghost mode.',
        action: 'Open the map',
      },
      paused: {
        title: 'The map is closed for now',
        body: (when: string | null) =>
          when
            ? `You turned on ghost mode, so the map near you stays closed until ${when}.`
            : 'You turned on ghost mode, so the map near you stays closed for 24 hours.',
      },
      places: 'Places show on the map once you share your rough area.',
    },
    elsewhere: 'What Seeker owners are buying',
    elsewhereNote: 'From everywhere, not just near you.',
    footer: 'Heat from verified people. Data by CoinGecko API. On-chain data by GeckoTerminal.',
    source: 'Data: CoinGecko',
    shareArea: 'Share my rough area',
    signInToCount: 'Sign in to count on the map',
    /** Public trades of Seeker owners. They are not on Thermal, and nobody knows where they are. */
    sample: {
      subtitle: (size: number | undefined) =>
        size ? `Public trades of ${size} sampled Seeker owners` : 'Public trades of sampled Seeker owners',
      note: 'Not people on Thermal, and not near you.',
      buyers: (buyers: number) => `${buyers} in the sample`,
      empty: 'Nothing here right now. A token shows once at least 3 of them have bought it.',
      footer: 'Public on-chain trades. Data by CoinGecko API. On-chain data by GeckoTerminal.',
    },
  },

  /** One hexagon on the map. */
  area: {
    title: 'This area',
    back: 'Back to the list',
    /** By hexagon size, from the biggest. */
    size: { 4: 'About 1,800 km²', 5: 'About 250 km²', 6: 'About 36 km²', 7: 'About 5 km²' },
    subtitle: (size: string, window: string) => `${size} · last ${window}`,
    people: 'people here',
    bought: {
      '1h': 'bought something in the last hour',
      '24h': 'bought something in the last 24 hours',
      '7d': 'bought something in the last 7 days',
    },
    fewer: 'Fewer than 3',
    groups: 'We only count groups of 3 or more, so nobody can be picked out.',
    warmth: {
      quiet: 'Too quiet to show any heat yet.',
      only: 'The only area on the map right now.',
      warmest: 'The warmest area on the map.',
      tied: 'One of the warmest areas on the map.',
      middle: (cooler: number, others: number) => `Warmer than ${cooler} of the other ${others} areas.`,
      coolest: 'Cooler than the other areas on the map.',
    },
    // Only offered with a screen reader on, because the hexagons themselves can't be reached then.
    explore: 'Look at the warmest area',
    next: 'Next area',
  },

  token: {
    buyers: (buyers: number, area: 'near' | 'region' | 'all') =>
      `${buyers} ${buyers === 1 ? 'buyer' : 'buyers'} ${{ near: 'near you', region: 'in your region', all: 'on Thermal' }[area]}`,
    inWindow: { '1h': 'In the last hour', '24h': 'In the last 24 hours', '7d': 'In the last 7 days' },
    change: (pct: string) => `${pct} in 24 hours`,
    noPrice: 'No price right now',
    chart: (low: string, high: string) => `Last 24 hours: low ${low}, high ${high}`,
    buy: (token: string) => `Buy ${token}`,
    pool: 'On-chain data by GeckoTerminal',
    poolHint: 'Opens the pool page in your browser',
    notFoundTitle: "We couldn't find this token",
    notFoundBody: 'The link may be wrong, or the token may be too new. Nothing else is affected.',
    back: 'Back',
    backToMap: 'Back to map',
  },

  safety: {
    someUnavailable: 'Some checks unavailable',
    /** The six sides of the hexagon. */
    sides: { selling: 'Selling', rules: 'Rules', owners: 'Owners', trading: 'Trading', age: 'Age', money: 'Money' },
    sideLevel: { ok: 'fine', warn: 'be careful', risk: 'red flag', none: 'not checked' },
    summary: {
      clear: 'We checked six sides and found nothing to worry about.',
      incomplete: "Nothing bad found, but we couldn't check everything.",
      warns: (count: number, symbol: string) =>
        count === 1
          ? `One thing to know before you buy ${symbol}.`
          : `${COUNT[count] ?? count} things to know before you buy ${symbol}.`,
      risks: (count: number, symbol: string) =>
        count === 1
          ? `One serious problem with ${symbol}.`
          : `${COUNT[count] ?? count} serious problems with ${symbol}.`,
    },
    noChecks: "We couldn't check this token right now. Be extra careful.",
    /** Read aloud before each line, where the icon is on screen. */
    level: { ok: 'Good', warn: 'Careful', risk: 'Red flag' },
    verdict: { healthy: 'Looks healthy', careful: 'Be careful', red: 'Red flags' },
    verdictLabel: (verdict: string) => `Safety check: ${verdict}`,
    footer: 'Our quick checks, not financial advice. Data by CoinGecko & GeckoTerminal.',
  },

  ghost: {
    on: "You're a ghost 👻 You can still look around everywhere. If you opened the map in the last 24 hours, your buys count until those 24 hours end.",
    toast: 'Ghost mode on. The map near you is closed for now.',
  },

  buy: {
    loadingQuote: 'Getting the best price…',
    hold: (usd: string) => `Hold to buy ${usd}`,
    anyway: (usd: string) => `Buy anyway · ${usd}`,
    /** The reason stands on its own when a screen reader is on, because holding is not needed then. */
    holdAnyway: (reason: string) => `${reason} Hold for 2 seconds to buy anyway.`,
    redFlags: 'This token has red flags.',
    success: (amount: string, symbol: string) => `Done. You received ${amount} ${symbol}.`,
    cancelled: 'No worries, nothing was sent.',
    lowSol: (sol: string) => `You need about ${sol} SOL more for this buy.`,
    lowSolQuote: "Here's the quote so you can see it.",
    priceMoved: "The price moved. Here's a fresh quote.",

    title: (token: string) => `Buy ${token}`,
    checking: 'Checking this token…',
    connect: 'Connect your wallet to buy. You will come right back here.',
    payWith: 'Pay with',
    have: (amount: string) => `${amount} in your wallet`,
    howMuch: 'How much',
    custom: 'Custom',
    customLabel: 'Amount in dollars',
    amount: {
      invalid: 'Type an amount like 15 or 7.50.',
      tooSmall: 'The smallest buy is $1.',
      tooLarge: 'The largest buy is $100.',
    },
    youPay: 'You pay',
    youGet: 'You get',
    approx: (amount: string) => `≈ ${amount}`,
    impact: 'Price impact',
    fees: 'Fees',
    feesTiny: 'less than $0.01',
    route: 'Best route via Jupiter',
    source: 'Price data by CoinGecko',
    nextPrice: (seconds: number) => `New price in ${seconds} s`,
    newPrice: 'Getting a new price…',
    unchecked: "We couldn't check this token's safety.",
    highImpact: (pct: string) => `This buy loses about ${pct} to price impact.`,
    noQuote: "We couldn't prepare this buy. Try again in a moment.",

    confirmQuestion: (usd: string, token: string) => `Buy ${token} for ${usd}?`,
    confirmYes: (usd: string) => `Yes, buy for ${usd}`,
    confirmNo: 'Not now',
    confirmHint: 'Asks you to confirm first',

    waitingForWallet: 'Waiting for your wallet…',
    sending: 'Sending your buy…',
    keepOpen: 'Keep Thermal open. This can take a minute or two.',

    // Before anything was sent.
    nothingSent: (why: string) => `${why} Nothing was sent.`,
    expired: 'That price ran out.',
    freshQuote: "Here's a fresh quote.",
    away: "You signed, but Thermal wasn't open to send the buy in time. Nothing was sent. Here's a fresh quote.",
    mismatch: "That quote didn't match what you picked.",
    busy: 'Another buy is still finishing.',
    reconnect:
      'Your wallet no longer accepts the saved connection. Nothing was sent. Buy again and your wallet will ask you to connect first.',
    wrongAccount:
      'That is a different account from the one you signed in with. Nothing was sent. Pick the same account, or sign in again.',
    signInAgain: 'Sign in again',
    changed: 'Your wallet changed this buy, so we stopped it. Nothing was sent. Try again, or use another wallet.',
    unsupported: "This wallet can't sign this kind of buy. Nothing was sent. Phantom or Solflare can.",
    sessionClosed: 'Your wallet closed before it finished.',
    noResponse: "Your wallet didn't answer. Open it once, then try again.",
    walletProblem: 'Your wallet could not sign this buy.',

    // After it was sent.
    successUnknownAmount: 'Done. Your buy went through.',
    failedTitle: "That buy didn't go through",
    failed: "You didn't get any tokens. You may have paid a small network fee.",
    retry: 'Back to the quote',
    unsureTitle: "We're not sure yet",
    unsure: (usd: string, token: string) =>
      `We couldn't confirm your ${usd} ${token} buy. It may still go through. Check it before you try again, so you don't buy twice.`,
    unsureTx: "If Solscan still can't find it after 2 minutes, it didn't go through.",
    unsureWallet: 'Look at the latest activity and your balance in your wallet app.',
    unsureWait: (seconds: number) => `You can start a new buy in ${seconds} s.`,
    unsureDone: "I've checked, start a new buy",
    solscan: 'View on Solscan',
    solscanCheck: 'Check on Solscan',
  },

  rooms: {
    chip: 'Room',
    chipLabel: 'Join or start a room',
    joinTitle: 'Join a room',
    joinBody: 'At an event? Join its room and see what the people there are buying, and nothing else.',
    scan: 'Scan the QR code',
    typeCode: 'Type the code',
    codeHint: 'It is under the QR code of the room. Codes never use 0, O, 1, I or L.',
    codeLabel: 'Room code, 6 letters and numbers',
    badCode: 'A room code has 6 letters and numbers.',
    join: 'Join room',
    signIn: 'Connect your wallet to use rooms. You will come right back here.',
    start: 'Start a room',
    newTitle: 'Start a room',
    newBody: 'People join with a QR code, a link or an NFC sticker. The room closes by itself.',
    nameLabel: 'Room name',
    namePlaceholder: 'Name it',
    badName: 'Use 2 to 40 letters, numbers and simple punctuation.',
    howLong: 'Open for',
    hours: { 4: '4 hours', 8: '8 hours', 24: '1 day', 72: '3 days' },
    open: 'Open the room',
    people: (count: number | null) =>
      count === null ? 'Fewer than 3 people. It lights up at 3.' : `${count} people are in.`,
    endsAt: (when: string) => `Closes ${when}`,
    share: 'Share room',
    shareMessage: (room: string, url: string) => `Join ${room} on Thermal: ${url}`,
    see: 'See what the room is buying',
    leave: 'Leave room',
    qr: (code: string) => `QR code to join. The code is ${code}.`,
    privacy:
      'Everyone here sees totals only. Never names, wallets or places. In a small room someone could still guess.',
    ghost: 'Ghost mode is on, so you can look, but your buys do not count.',
    switching: (room: string) => `You will leave ${room}.`,
    invited: 'You are invited',
    openRoom: 'Open room',
    camera: 'Thermal needs the camera to read the QR code. Nothing is recorded.',
    allowCamera: 'Allow camera',
    cameraSettings: 'Open phone settings',
    point: 'Point the camera at the QR code of the room.',
    notOurs: 'That is not a Thermal room code.',
    inRoom: 'In this room',
    invite: 'Invite people',
    empty: {
      title: 'The room is warming up.',
      body: 'A token shows here once at least 3 people in the room have bought it.',
    },
    created: 'Your room is live. Share the code or tap a sticker to let people in.',
    /** The room name is set in bold. */
    joined: (room: string) => ({ lead: "You're in ", name: room, rest: ". Here's what the room is buying." }),
  },

  /** Everyone who asks gets the same people for an answer. */
  crowd: {
    who: (source: 'community' | 'seeker-sample', size: number | null) =>
      source === 'community' ? 'people on Thermal' : size ? `${size} Seeker owners` : 'Seeker owners',
    bought: (buyers: number, who: string, token: string) => `${buyers} of ${who} bought ${token} this week.`,
    boughtPlain: (buyers: number, who: string, token: string) => `${buyers} ${who} bought ${token} this week.`,
    hardly: (who: string, token: string) => `Hardly any of ${who} bought ${token} this week.`,
    still: {
      all: 'All of them still have it.',
      some: (n: number) => `${n} still have it.`,
      few: 'Fewer than 3 still have it.',
    },
    soldToday: (n: number) => `${n} sold today`,
    boughtToday: (n: number) => `${n} bought today`,
    holds: (n: number, of: number) => `${n} of ${of} still have it`,
    quiet: 'Quiet today',
    nobody: 'Hardly anyone here has it',
    paid: {
      even: (price: string) => `They paid about ${price}, close to the price now.`,
      up: (price: string, pct: string) => `They paid about ${price}. That is up ${pct} now.`,
      down: (price: string, pct: string) => `They paid about ${price}. That is down ${pct} now.`,
    },
    rule: 'We never show groups of 1 or 2. So "hardly any" can also be nobody.',
    sample:
      'A random sample of Genesis Token holders, counted from their public trades. Moving a coin, for example to stake it, is not selling.',
    picture: (lit: number, of: number) => `Picture: ${lit} of ${of} places are lit.`,
    share: 'Share this answer',
    link: (url: string) => `Asked on Thermal: ${url}`,
  },

  ask: {
    bar: 'Ask about a coin',
    title: 'Ask the Seekers',
    body: 'Paste a link, a post or an address. We ask real Seeker owners if they bought it, and if they kept it.',
    placeholder: 'Link, address or $name',
    paste: 'Paste',
    ask: 'Ask them',
    asking: 'Asking Seeker owners…',
    nothing: {
      title: 'We found no Solana coin in that.',
      body: 'Try the address of the coin, or a link from pump.fun, DexScreener, Jupiter or GeckoTerminal.',
      post: 'We opened the post, but it names no coin. Pictures cannot be read.',
    },
    empty: 'There is nothing to paste. Copy a link or an address first.',
    several: 'Which one?',
    copies: {
      title: (count: number, name: string) => `${count} coins are called ${name}.`,
      body: 'Anyone can copy a name. The one real people bought is on top.',
    },
    best: 'Real people bought this one',
    listed: 'Listed on CoinGecko',
    copy: 'May be a copy',
    tip: {
      title: 'Works inside X and Telegram',
      body: 'Tap Share on a post and pick Thermal. Or select any text, open the menu, and tap Ask the Seekers.',
    },
  },

  coins: {
    open: 'My coins',
    title: 'My coins',
    body: 'What real people do with the coins you own.',
    signIn: { title: 'Connect your wallet', body: 'We read your coins to compare, and keep nothing.' },
    empty: 'No coins worth $1 or more in this wallet yet. Below is what everyone else is doing.',
    leaving: 'People are leaving',
    arriving: 'People are coming in',
    you: {
      less: (pct: string) => `You paid ${pct} less than they did`,
      more: (pct: string) => `You paid ${pct} more than they did`,
      same: 'You paid about the same as they did',
    },
    worth: (usd: string) => `${usd} in your wallet`,
    moves: 'Where Seeker owners are moving',
    movesBody: (size: number | null) =>
      size ? `${size} sampled owners, the last 24 hours.` : 'Sampled owners, the last 24 hours.',
    movesOwn: 'People on Thermal, the last 24 hours.',
    in: 'Coming in',
    out: 'Leaving',
    stillMoves: 'Nothing clear right now. A coin shows here once 3 or more people move the same way.',
    few: 'fewer than 3',
    balance: (bought: string, sold: string) => `${bought} bought, ${sold} sold`,
  },

  /** Shown by the phone itself, also when the app is closed. */
  alerts: {
    channel: 'Heat around you',
    nearTitle: 'Heat spike near you 🔥',
    regionTitle: 'Heat spike in your region 🔥',
    roomTitle: (room: string) => `Hot in ${room} 🔥`,
    body: (people: number, symbol: string) =>
      `${people} people bought ${symbol} in the last hour. Tap to see its safety check.`,
    leavingTitle: (symbol: string) => `People are leaving ${symbol}`,
    leavingBody: (n: number, who: string) => `${n} of ${who} sold today. You still have it.`,
    hello: {
      title: 'Alerts are on',
      body: 'We tell you when people around you buy the same token, or leave one of your coins.',
    },
    denied: 'Your phone blocks notifications from Thermal. You can allow them in the phone settings.',
  },

  widget: {
    name: 'Hot near you',
    owners: 'Seeker owners buy',
    everywhere: 'Everywhere',
    sample: 'Sample',
    source: 'Data: CoinGecko',
    coins: 'My coins',
    moves: 'Coming and going',
    sold: 'sold',
    bought: 'bought',
    holds: 'still have it',
    gone: 'let it go',
    quiet: 'Quiet today',
    hottest: 'Hottest coin',
    who: {
      near: 'people near you bought it today',
      sample: (of: number | null) => (of ? `of ${of} Seeker owners bought it today` : 'Seeker owners bought it today'),
      thermal: 'people on Thermal bought it today',
      trending: 'in 24 hours. Trending on Solana',
    },
  },

  widgets: {
    title: 'Pick a widget',
    body: 'This is what they show right now. We only add the one you choose.',
    add: 'Add this one',
    adding: 'Waiting for your phone',
    added: 'It is on your home screen',
    another: 'Add it again',
    byHand: 'Your phone does not let apps add widgets. Long-press your home screen, choose Widgets, then Thermal.',
    hottest: { name: 'Hottest coin', body: 'Small. The one coin most people bought, at a glance.' },
    heat: { name: 'Heat near you', body: 'Wide. The top three. The more buyers, the larger and the warmer.' },
    coins: { name: 'My coins', body: 'Wide. Every hexagon is one real person who bought or sold today.' },
  },

  settings: {
    title: 'Settings',
    open: 'Open settings',
    ghost: 'Ghost mode',
    ghostBody:
      'Leave the map. If you opened the map in the last 24 hours, your buys still count until those 24 hours end, and the map stays closed to you for 24 hours.',
    signedOut: "You're looking around without a wallet.",
    disconnect: 'Disconnect wallet',
    deleteData: 'Delete my data',
    deleteYes: 'Yes, delete it',
    keep: 'Keep my data',
    privacy: 'Privacy policy',
    about: 'Data by CoinGecko API',
    changeCity: 'Change city',
    alerts: 'Heat alerts',
    alertsBody:
      'When 3 or more people around you buy the same token, or leave a coin you own. At most 3 a day, never at night.',
    alertsNoArea: 'Connect your wallet, share your rough area or join a room first.',
    widget: 'Home screen widgets',
    skr: 'SKR holder',
    room: 'Room',
    noRoom: 'Join or start',
    place: 'Map area',
    shared: 'My rough area',
    terms: 'Terms of use',
    areaSize: 'Area size',
    areaSizeBody: 'How big an area you count in on the map. Your exact spot stays on your phone either way.',
    areaSizes: {
      7: { name: 'Neighbourhood', body: 'About 5 km². Your heat shows close to home.' },
      6: { name: 'City', body: 'About 36 km². Harder to tell where you are, with less detail on the map.' },
    },
    deleteConfirm:
      "This removes your check-ins, trades we've stored, rooms and alerts. Your wallet and tokens are not touched.",
  },

  states: {
    offline: (ago: string) => `You're offline. Showing what we saw ${ago}.`,
    offlineEmpty: "You're offline. This fills in as soon as you're back.",
    offlineTitle: "You're offline",
    offlineBody: 'We have nothing saved for this one yet. It loads as soon as you are back.',
    crashTitle: 'That was us, not you.',
    crashBody: 'Something on this screen broke. Your wallet and tokens are not affected.',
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
    tokenNotFound: "We couldn't find this token.",
    invalidToken: "This isn't a token you can buy.",
    sameToken: "You can't pay with the token you are buying.",
    noRoute: "We couldn't find a way to buy this token right now.",
    busy: 'Many people are buying right now. Try again in a moment.',
    priceUnavailable: "We can't get a price we trust right now. Try again in a moment.",
    swapUnavailable: 'Buying is not available right now. Try again in a moment.',
    roomNotFound: 'No room has this code. Check it and try again.',
    roomEnded: 'This room has ended.',
    roomFull: 'This room is full.',
    orderGone: 'This quote is no longer available.',
    transactionChanged: 'Your wallet changed this buy, so we stopped it.',
  },
} as const
