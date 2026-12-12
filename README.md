<p align="center"><img src="dapp-store/assets/banner-1200x600.png" alt="Thermal. Feel the heat around you."></p>
<h1 align="center">Thermal</h1>
<p align="center"><b>Feel the heat around you.</b><br>
See what verified Seeker owners near you are buying, live, on a calm map,<br>
with a CoinGecko safety check and one-tap buy.</p>
<p align="center">
<a href="https://github.com/Prashant-Mishra-12569/thermal/releases">Download the APK</a> ·
<a href="https://getthermal.pages.dev">Website</a> ·
<a href="https://getthermal.pages.dev/privacy">Privacy</a>
</p>
<p align="center"><a href="https://github.com/Prashant-Mishra-12569/thermal/actions/workflows/ci.yml"><img src="https://github.com/Prashant-Mishra-12569/thermal/actions/workflows/ci.yml/badge.svg" alt="ci"></a></p>

<!-- screenshots -->

## What it does

- **A map of real buying.** Each glowing hexagon is a group of at least three verified people nearby. Warmer and taller means more of them bought something recently.
- **A safety check in plain words.** Every token is drawn as one hexagon. Problem sides run hot and break away from it, so trouble is visible before you read anything.
- **Buy in one hold.** Pay with SOL, USDC or SKR, hold the button, approve in your own wallet.
- **Still holding?** Each token says how many of its buyers still have it, so you see conviction and not only noise.
- **Event rooms.** Scan a QR code, open a link or tap an NFC sticker, and see only what the people in that room are buying.
- **On your home screen.** A widget with the three hottest tokens around you, and an alert when three or more people near you buy the same thing. Both work while the app is closed.

## Try it in two minutes

No Seeker and no funds needed.

1. Install the APK on a phone or an emulator, together with Phantom, Solflare or Solana Mobile's Fake Wallet (`npx solana-mobile@latest device install fakewallet`).
2. Share your rough area, or pick a city. Connect the wallet: one approval signs you in.
3. Open **All Seekers**. While Thermal is young, this list shows the public trades of 150 randomly sampled Seeker owners, live from CoinGecko and labelled as a sample.
4. Tap a token to see its hexagon, then **Buy** to see a live Jupiter quote. An empty wallet is told exactly what is missing.
5. Tap **+ Room**, start one, and join it from a second device with the QR code.

## Why only on a phone

| The phone has | Thermal uses it for |
|---|---|
| Approximate location | Your hexagon, about 5 km² wide. It is worked out on the phone; the exact position never leaves it. The app cannot even ask for precise location. |
| A wallet, through Seeker Connect and Mobile Wallet Adapter | Sign in with one approval, and sign every buy yourself |
| A Seeker Genesis Token | Proof that a real Seeker owner is behind a wallet |
| Camera | Scan the QR code of an event room |
| NFC | Tap a sticker that holds a room link. Android opens Thermal in the room, without any extra permission |
| A home screen | A widget with the three hottest tokens around you |
| Background work and notifications | The phone itself looks around every 15 minutes and raises the alert. No push token, and no server that knows who wants alerts |
| Haptics | Hold to buy, with ticks you can feel |

## How Coingecko API is used

CoinGecko is the engine. Without it there is no heat, no safety check and no price.

| Endpoint | What it powers | Where in code |
|---|---|---|
| `/onchain/networks/solana/wallets/{address}/trades` | **The heat:** what each verified wallet bought. Also the "Verified wallet" check at sign-in | [ingest.ts](apps/api/src/jobs/ingest.ts), [tier.ts](apps/api/src/services/tier.ts), [buys.ts](packages/shared/src/buys.ts) |
| `/onchain/networks/solana/wallets/{address}/trades`, for a sample | **"What Seeker owners are buying":** 150 random Seeker Genesis Token holders, found on chain and read every 2 hours | [pulse.ts](apps/api/src/jobs/pulse.ts), [holders.ts](apps/api/src/services/holders.ts) |
| `/onchain/wallets/{address}/balances` | **"Still holding":** what buyers have left, compared with what they bought | [holdings.ts](apps/api/src/jobs/holdings.ts) |
| `/onchain/networks/solana/tokens/{address}` | Token page, price and main pool | [token.ts](apps/api/src/services/token.ts) |
| `/onchain/networks/solana/tokens/{address}/info` | Safety: mint and freeze authority, GeckoTerminal score, creator's share | [token.ts](apps/api/src/services/token.ts), [safety.ts](packages/shared/src/safety.ts) |
| `/onchain/networks/solana/tokens/{address}/top_holders` | Safety: who holds it | [token.ts](apps/api/src/services/token.ts), [chain.ts](apps/api/src/services/chain.ts) |
| `/onchain/networks/solana/tokens/{address}/trades` | Safety: share of unusual trades | [token.ts](apps/api/src/services/token.ts) |
| `/onchain/networks/solana/tokens/{address}/pools` | Safety: how long it has been trading | [token.ts](apps/api/src/services/token.ts) |
| `/onchain/networks/solana/pools/{pool}/liquidity_events` | Safety: was liquidity pulled today | [token.ts](apps/api/src/services/token.ts) |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | 24-hour chart | [token.ts](apps/api/src/services/token.ts) |
| `/onchain/networks/solana/tokens/multi/{addresses}` | Names and images in lists | [market.ts](apps/api/src/services/market.ts) |
| `/onchain/simple/networks/solana/token_price/{addresses}` | Prices in lists, and the dollar cap on every buy | [market.ts](apps/api/src/services/market.ts), [pay.ts](apps/api/src/services/pay.ts) |
| `/onchain/networks/solana/trending_pools` | "Trending on Solana", shown when your area is quiet and labelled as global | [market.ts](apps/api/src/services/market.ts) |

**Attribution** is on the map, under every list, on the token page with a link to the pool on GeckoTerminal, on the buy screen and in Settings.

**Credits** are spent on purpose: every background job has its own daily budget that survives a restart ([pulse.ts](apps/api/src/db/pulse.ts)), and everything on screen is cached and shared between users.

### What we learned from the data

- **`kind` is the pool's view, not the wallet's.** The same swap direction shows up as both "buy" and "sell", and one swap can be several rows. Thermal adds up what went in and out of the wallet per transaction instead. On 1,440 real transactions the simple filter counted 10 buys that were not buys and missed 10 that were, against 401 correct ones.
- **"Top 10 wallets" are mostly not wallets.** We looked up the ten largest accounts of 217 Solana tokens on chain. A plain 60% rule called 38 of 60 established tokens risky. Much of that supply sits in staking programs, locks and shared vaults, so Thermal judges ordinary wallets and names the rest separately.
- **"Can you sell it?" needs a real answer.** The honeypot field was unknown for 212 of those 217 tokens, so Thermal also reads what the token's own settings allow and asks Jupiter what selling $10 would bring in right now.
- **Many "buys" are parked money.** Seeker owners move in and out of new dollar tokens and staked SOL all week. New ones appear faster than any list, so Thermal recognises them by their price: a dollar that hardly moves, or a name ending in SOL worth a little more than SOL ([mints.ts](packages/shared/src/mints.ts)).

## How Solana Mobile is used

| Feature | What it does | Where in code |
|---|---|---|
| Seeker Connect and Mobile Wallet Adapter | Connects to the Seeker's own wallet, or to any Android wallet such as Phantom, Solflare or the Fake Wallet | [seeker-wallet.ts](apps/mobile/src/wallet/seeker-wallet.ts) |
| Sign In With Solana | Connect and sign in with a single approval. The server checks a one-time request, the domain and the signature | [sign-in.ts](apps/mobile/src/wallet/sign-in.ts), [siws.ts](apps/api/src/services/siws.ts), [auth.ts](apps/api/src/routes/auth.ts) |
| Seeker Genesis Token | Gives the Verified Seeker tier. One token counts for one wallet, enforced by the database | [solana.ts](apps/api/src/services/solana.ts), [auth.ts](apps/api/src/routes/auth.ts) |
| Jupiter swap on mainnet, signed in the wallet | The buy. The server prices it, caps it at $100 and sends each order once | [swap.ts](apps/api/src/services/swap.ts), [buy.ts](apps/mobile/src/buy/buy.ts) |
| SKR | Pay with SKR | [pay.ts](apps/api/src/services/pay.ts), [buy screen](apps/mobile/app/buy/%5Bmint%5D.tsx) |
| Digital Asset Links | Lets wallets verify that the app belongs to the website, and opens room links straight in the app | [assetlinks.json](apps/site/.well-known/assetlinks.json) |

## Who counts on the map

| Tier | How | Weight |
|---|---|---|
| Verified Seeker | Holds a Seeker Genesis Token no other Thermal wallet has used | 1.0 |
| Verified wallet | At least 3 trades in the last 30 days | 0.5 |
| Explorer | Anyone else. Sees everything, adds no heat | 0 |

## Privacy by design

- **The phone sends a hexagon, never a position.** Precise and background location are blocked in the app's manifest.
- **Nothing about fewer than three people is ever shown:** no hexagon, no token, no count.
- **Comparing views does not help either.** People are placed in fixed groups of at least three that are only ever counted together, so the difference between any two answers from the same moment is zero or at least three people. A test checks this across thousands of overlapping queries: [blocks.ts](apps/api/src/lib/blocks.ts), [blocks.test.ts](apps/api/test/blocks.test.ts).
- **No wallet address is ever sent to another user.**
- **Rooms never show a place.** Otherwise someone could invite you into a room with two accounts of their own and read your area off its map.
- **Alerts and the widget are worked out on the phone.** The server never learns who wants them.
- **Ghost mode** takes you off the map, and **Delete my data** removes everything stored about you.

What remains: someone watching one area over time can see a count change after a buy. Counts are cached for a minute, and time windows move in ten-minute steps, to make that harder.

## Architecture

```text
 ANDROID APP (Expo)               THERMAL API (Hono on Node, Railway)        OUTSIDE
 MapLibre, H3, hold to buy  ───▶  sign-in, check-ins, heat, rooms, swaps  ─▶ CoinGecko
 widget and alerts, also          Postgres, in-memory cache, scheduler    ─▶ Jupiter
 while the app is closed          every 5 min: new trades, the sample,    ─▶ Helius (Solana RPC)
        │ signs                                what buyers still hold
 Phantom, Solflare, Seeker        Website and room links: Cloudflare Pages
```

The app holds no keys. Its only setting is the API address.

## Run it yourself

You need Node 22 or newer. For the app you also need JDK 21, the Android SDK and a phone or emulator with a Solana wallet.

**1. API**

```bash
cd apps/api
npm install
cp .env.example .env    # add your keys; every value is optional for a first start
npm run dev             # http://localhost:8787/v1/health
```

Sign-in needs `DATABASE_URL` (Postgres) and `JWT_SECRET`. Tables are created on start. Wallets only accept sign-in for the domain in `APP_DOMAIN`, so it must match the identity in [app-config.ts](apps/mobile/constants/app-config.ts).

**2. App**

```bash
cd apps/mobile
npm install
cp .env.example .env
npx expo run:android    # a development build; Expo Go cannot open wallets
```

**3. Tests** (more than 700, run on every push)

```bash
cd packages/shared && npm install && npm test
cd apps/api && npm test
cd apps/mobile && npm test
```

On Windows, start the tests from a path with a capital drive letter (`C:\`), or Vitest loads itself twice.

## .env.example

`apps/api/.env.example`

```bash
PORT=
DATABASE_URL=
APP_DOMAIN=
COINGECKO_API_KEY=
CG_BASE=
JUPITER_API_KEY=
HELIUS_RPC_URL=
JWT_SECRET=
```

`apps/mobile/.env.example`

```bash
EXPO_PUBLIC_API_URL=https://thermal-api-production-898c0ea1.up.railway.app
```

## Built during the hackathon

Thermal was started on 11 December 2026 for Long Tail, from the official Solana Mobile `expo-kit-minimal` template. The [first commit](https://github.com/Prashant-Mishra-12569/thermal/commit/cd540a2) is the untouched template. Everything else was built after it.

## dApp Store ready

Signed release APK with its own key, package id, icon, banner, screenshots, listing text, [privacy policy](https://getthermal.pages.dev/privacy) and [terms](https://getthermal.pages.dev/terms) are prepared in [dapp-store](dapp-store/README.md).

## License and credits

MIT. Template files in `apps/mobile` keep their [original license](apps/mobile/LICENSE).

Market data powered by CoinGecko API. On-chain data by GeckoTerminal. Maps © OpenStreetMap contributors, tiles by OpenFreeMap. Swaps by Jupiter. Not financial advice.
