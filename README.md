<p align="center"><img src="dapp-store/assets/banner-1200x600.png" alt="Thermal. Feel the heat around you."></p>
<h1 align="center">Thermal</h1>
<p align="center"><b>A calm, live map of what verified Seeker owners near you are buying.</b><br>
With a CoinGecko safety check in plain words, and a buy you sign in your own wallet.</p>
<p align="center">
<a href="https://github.com/Prashant-Mishra-12569/thermal/releases/latest/download/thermal.apk"><b>⬇ Download the APK</b></a> ·
<a href="https://getthermal.pages.dev">Website with live data</a> ·
<a href="#try-it-in-two-minutes">Try it in two minutes</a> ·
<a href="#how-coingecko-api-is-used">CoinGecko</a> ·
<a href="#how-solana-mobile-is-used">Solana Mobile</a>
</p>
<p align="center">
<a href="https://github.com/Prashant-Mishra-12569/thermal/actions/workflows/ci.yml"><img src="https://github.com/Prashant-Mishra-12569/thermal/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
<a href="https://github.com/Prashant-Mishra-12569/thermal/releases/latest"><img src="https://img.shields.io/github/v/release/Prashant-Mishra-12569/thermal?color=ff6a3d" alt="release"></a>
<img src="https://img.shields.io/badge/tests-730-1f9d6b" alt="730 tests">
<img src="https://img.shields.io/badge/Android-7%2B-15120f" alt="Android 7 or newer">
<img src="https://img.shields.io/badge/Solana-mainnet-e8336b" alt="Solana mainnet">
<img src="https://img.shields.io/badge/license-MIT-6b645c" alt="MIT">
</p>

<table>
<tr>
<td><img src="docs/screenshots/home-dark.webp" alt="Home screen with the Thermal widget: three glowing hexagons, sized by the number of buyers"></td>
<td><img src="docs/screenshots/list-full.webp" alt="What Seeker owners are buying, with buyers and how many still hold"></td>
<td><img src="docs/screenshots/token.webp" alt="JUP as a hexagon: five sides are solid, the Owners side breaks away"></td>
<td><img src="docs/screenshots/buy.webp" alt="Buying 10 dollars of JUP with SOL through Jupiter"></td>
<td><img src="docs/screenshots/room.webp" alt="An event room as a ticket with a QR code"></td>
</tr>
<tr align="center"><td>Widget</td><td>Who buys, who holds</td><td>Safety at a glance</td><td>Buy</td><td>Event rooms</td></tr>
</table>

Every number in these pictures is live data from 12 December 2026. Nothing in Thermal is mocked.

## Contents

[The idea](#the-idea) · [Try it in two minutes](#try-it-in-two-minutes) · [Why only on a phone](#why-only-on-a-phone) · [How Coingecko API is used](#how-coingecko-api-is-used) · [How Solana Mobile is used](#how-solana-mobile-is-used) · [Architecture](#architecture) · [Privacy by design](#privacy-by-design) · [Engineering notes](#engineering-notes) · [API](#api) · [Run it yourself](#run-it-yourself) · [Tests](#tests)

## The idea

Crypto feeds show what people *say*. Thermal shows what verified people around you actually *buy*, and how many of them still hold it.

- **A map of real buying.** Each glowing hexagon is a group of at least three verified people nearby. Warmer and taller means more of them bought something recently.
- **A safety check you can see.** Every token is one hexagon with six sides. Sound sides stay solid. Problem sides run hot and break away, so trouble is visible before you read anything.
- **Conviction, not only noise.** "34 bought, 13 still holding" is worked out from what each buyer has left.
- **Buy in one hold.** Pay with SOL, USDC or SKR, hold the button, approve in your own wallet. At most $100 at a time.
- **Event rooms.** Scan a QR code, open a link or tap an NFC sticker, and see only what the people in that room are buying.
- **On your home screen.** The widget is a small thermal picture: the three hottest tokens as hexagons, as large and as warm as their number of buyers. An alert tells you when three or more people near you buy the same thing.

## Try it in two minutes

No Seeker and no funds needed. This path was tested from a clean install on an Android 15 emulator.

1. Install [`thermal.apk`](https://github.com/Prashant-Mishra-12569/thermal/releases/latest/download/thermal.apk) on a phone, or [`thermal-emulator.apk`](https://github.com/Prashant-Mishra-12569/thermal/releases/latest/download/thermal-emulator.apk) on an x86_64 emulator. You also need Phantom, Solflare or the Fake Wallet: `npx solana-mobile@latest device install fakewallet`.
2. Share your rough area, or pick a city. Connect the wallet: **one approval connects and signs you in.**
3. Open **All Seekers**. While Thermal is young, this list shows the public trades of 150 randomly sampled Seeker owners, live from CoinGecko and labelled as a sample.
4. Tap a token and read its hexagon, then **Buy** for a live Jupiter quote. An empty wallet is told exactly what is missing.
5. Tap **+ Room** and start one. Add the widget and turn on alerts in Settings.

No Android at hand? The [website](https://getthermal.pages.dev) runs the same live list and the same safety check.

## Why only on a phone

| The phone has | Thermal uses it for |
|---|---|
| Approximate location | Your hexagon, about 5 km² wide. It is worked out on the phone; the exact position never leaves it. The app cannot even ask for precise location |
| A wallet, through Seeker Connect and Mobile Wallet Adapter | Sign in with one approval, and sign every buy yourself |
| A Seeker Genesis Token | Proof that a real Seeker owner is behind a wallet |
| A home screen | A widget with the three hottest tokens around you, in light and dark |
| Background work and notifications | The phone itself looks around every 15 minutes and raises the alert. There is no push token, and no server that knows who wants alerts |
| Camera | Scans the QR code of an event room |
| NFC | Tap a sticker that holds a room link. Android opens Thermal in the room, without any extra permission |
| Haptics | Hold to buy, with ticks you can feel |

## How Coingecko API is used

CoinGecko is the engine. Without it there is no heat, no safety check and no price. Twelve endpoints:

| Endpoint | What it powers | Where in code |
|---|---|---|
| `/onchain/networks/solana/wallets/{address}/trades` | **The heat:** what each verified wallet bought. Also the "Verified wallet" check at sign-in, and **"What Seeker owners are buying":** 150 random Genesis Token holders, found on chain and read every 2 hours | [ingest.ts](apps/api/src/jobs/ingest.ts), [pulse.ts](apps/api/src/jobs/pulse.ts), [tier.ts](apps/api/src/services/tier.ts), [buys.ts](packages/shared/src/buys.ts) |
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
| `/onchain/networks/solana/trending_pools` | "Trending on Solana", shown when even Seeker owners are quiet, and labelled as global | [market.ts](apps/api/src/services/market.ts) |

**Credits** are spent on purpose. Every background job has its own daily budget that survives a restart ([pulse.ts](apps/api/src/db/pulse.ts)), people using the app always come before the sample, and everything on screen is cached and shared between users.

**Attribution** is on the map, under every list, on the widget, on the token page with a link to the pool on GeckoTerminal, on the buy screen, in Settings and on the website.

### From a swap to a glow

```mermaid
flowchart LR
  A["CoinGecko<br/>wallet trades"] --> B["Net result per<br/>transaction"]
  B --> C{"At least $5,<br/>not a dollar token<br/>or staked SOL?"}
  C -- no --> X["Ignored"]
  C -- yes --> D[("Postgres<br/>kept 8 days")]
  D --> E["Groups of 3 or more<br/>people, fixed"]
  P["Check-in<br/>one hexagon, 24 h"] --> E
  E --> F["Heat =<br/>tier weight × recency"]
  F --> G["Map, list,<br/>widget, alerts"]
  H["CoinGecko<br/>wallet balances"] --> I["Still holding"]
  D --> I --> G
```

Heat of a cell is the sum over its buyers of `weight × e^(−age / τ)`, with τ = 2 hours for the short windows and 24 hours for the week: [heat.ts](packages/shared/src/heat.ts).

### What we learned from the data

- **`kind` is the pool's view, not the wallet's.** The same swap direction shows up as both "buy" and "sell", and one swap can be several rows. Thermal adds up what went in and out of the wallet per transaction instead. On 1,440 real transactions the simple filter counted 10 buys that were not buys and missed 10 that were, against 401 correct ones.
- **"Top 10 wallets" are mostly not wallets.** We looked up the ten largest accounts of 217 Solana tokens on chain. A plain 60% rule called 38 of 60 established tokens risky. Much of that supply sits in staking programs, locks and shared vaults, so Thermal judges ordinary wallets and names the rest separately.
- **"Can you sell it?" needs a real answer.** The honeypot field was unknown for 212 of those 217 tokens, so Thermal also reads what the token's own settings allow and asks Jupiter what selling $10 would bring in right now.
- **Many "buys" are parked money.** Seeker owners move in and out of new dollar tokens and staked SOL all week. New ones appear faster than any list, so Thermal recognises them by their price: a dollar that hardly moves, or a name ending in SOL worth a little more than SOL ([mints.ts](packages/shared/src/mints.ts)).

### The safety check

```mermaid
flowchart TB
  subgraph sources [" "]
    direction LR
    CG["CoinGecko and GeckoTerminal<br/>7 calls"]
    CH["Solana, read directly<br/>mint, extensions, account owners"]
    JU["Jupiter<br/>a $10 sale on paper"]
  end
  sources --> K["11 checks"]
  K --> S1["Selling"] & S2["Rules"] & S3["Owners"] & S4["Trading"] & S5["Age"] & S6["Money"]
  S1 & S2 & S3 & S4 & S5 & S6 --> V{"Worst side"}
  V -- "a serious problem" --> R["Red flags<br/>pieces far apart, longer hold to buy"]
  V -- "something to know" --> Y["Be careful"]
  V -- "all fine, nothing missing" --> G["Looks healthy"]
```

A check without data is left out and said so. A token can never be called healthy when one of the main checks is missing, when ten accounts hold three quarters of it, or when its price doubled or halved today.

## How Solana Mobile is used

| Feature | What it does | Where in code |
|---|---|---|
| Seeker Connect and Mobile Wallet Adapter | Connects to the Seeker's own wallet, or to any Android wallet such as Phantom, Solflare or the Fake Wallet | [seeker-wallet.ts](apps/mobile/src/wallet/seeker-wallet.ts) |
| Sign In With Solana | Connect and sign in with a single approval. The server checks a one-time request, the domain and the signature | [sign-in.ts](apps/mobile/src/wallet/sign-in.ts), [siws.ts](apps/api/src/services/siws.ts), [auth.ts](apps/api/src/routes/auth.ts) |
| Seeker Genesis Token | Gives the Verified Seeker tier. One token counts for one wallet, enforced by the database | [solana.ts](apps/api/src/services/solana.ts), [auth.ts](apps/api/src/routes/auth.ts) |
| Genesis Token holders | A fair random sample of all Seeker owners, read from Token-2022 accounts | [holders.ts](apps/api/src/services/holders.ts) |
| Jupiter swap on mainnet, signed in the wallet | The buy. The server prices it, caps it at $100 and sends each order once | [swap.ts](apps/api/src/services/swap.ts), [buy.ts](apps/mobile/src/buy/buy.ts) |
| SKR | Pay with SKR, and a flair for people who hold it | [pay.ts](apps/api/src/services/pay.ts), [skr-flair.tsx](apps/mobile/src/settings/skr-flair.tsx) |
| Digital Asset Links | Lets wallets verify that the app belongs to the website, and opens room links straight in the app | [assetlinks.json](apps/site/.well-known/assetlinks.json) |
| dApp Store | Listing, screenshots, signed APK with its own key | [dapp-store](dapp-store/README.md) |

### Sign in: one approval

```mermaid
sequenceDiagram
  actor U as You
  participant A as Thermal app
  participant W as Wallet
  participant S as Thermal API
  participant C as Solana and CoinGecko
  A->>S: Ask for a sign-in request
  S-->>A: One-time nonce, domain, 10 minutes
  A->>W: authorize + sign in (one opening)
  W->>U: Show the message
  U->>W: Approve
  W-->>A: Account and signature
  A->>S: Verify
  S->>S: Burn nonce, check domain and ed25519 signature
  S->>C: Genesis Token? SKR? At least 3 trades in 30 days?
  C-->>S: Tier
  S-->>A: Session for 7 days, tier
```

Wallets without `signIn` fall back to signing the same text as a message.

| Tier | How | Weight |
|---|---|---|
| Verified Seeker | Holds a Seeker Genesis Token no other Thermal wallet has used | 1.0 |
| Verified wallet | At least 3 trades in the last 30 days | 0.5 |
| Explorer | Anyone else. Sees everything, adds no heat | 0 |

### Buy: the wallet signs, the server cannot change it

```mermaid
sequenceDiagram
  actor U as You
  participant A as Thermal app
  participant S as Thermal API
  participant J as Jupiter
  participant W as Wallet
  A->>S: $10 of JUP, pay with SOL
  S->>J: Quote and transaction
  J-->>S: Unsigned transaction
  S->>S: Price it a second time, enforce $100, remember the exact message
  S-->>A: Quote, refreshed every 15 s
  U->>A: Hold the button
  A->>W: Sign this transaction
  U->>W: Approve
  W-->>A: Signed
  A->>S: Send
  S->>S: Same message? Signed by this wallet? Never sent before?
  S->>J: Execute once
  J-->>A: Done, or failed, or "we are not sure yet"
```

An unclear result is never shown as "nothing happened". The app keeps it, links to the explorer and stops you from buying twice by accident.

## Architecture

```mermaid
flowchart TB
  subgraph phone ["Android phone"]
    UI["App<br/>Expo 58, React Native 0.88<br/>MapLibre, H3, Reanimated"]
    BG["Background<br/>widget and alerts"]
    WA["Wallet app<br/>Seeker, Phantom, Solflare"]
    UI <-- "Mobile Wallet Adapter" --> WA
  end
  subgraph api ["Thermal API, Hono on Node, Railway"]
    R["Routes<br/>zod, rate limits, JWT"]
    SV["Heat, safety, swap, rooms"]
    J["Jobs<br/>trades every 5 min<br/>sample every 2 h<br/>balances every 30 min"]
    DB[("Postgres")]
    R --> SV --> DB
    J --> DB
  end
  subgraph out ["Outside"]
    CG["CoinGecko"]
    JU["Jupiter"]
    HE["Solana via Helius"]
  end
  SITE["Website, Cloudflare Pages<br/>live data, room links"]
  UI -- "a hexagon, never a position" --> R
  BG --> R
  SITE --> R
  SV --> CG & JU & HE
  J --> CG & HE
  UI -- "map tiles" --> OF["OpenFreeMap"]
```

The app holds no keys. Its only setting is the API address.

| Part | What | Size |
|---|---|---|
| [apps/mobile](apps/mobile) | The Android app. Native, from the official Solana Mobile template | 337 tests |
| [apps/api](apps/api) | The server. No framework beyond Hono, plain SQL migrations | 295 tests |
| [packages/shared](packages/shared) | Pure logic used by both: heat, k-anonymity, safety rules, net buys | 98 tests |
| [apps/site](apps/site) | The website. No build step, no tracker, strict content policy | |

## Privacy by design

- **The phone sends a hexagon, never a position.** Precise and background location are blocked in the app's manifest.
- **Nothing about fewer than three people is ever shown:** no hexagon, no token, no count.
- **Comparing views does not help either.** People are placed in fixed groups of at least three that are only ever counted together, so the difference between any two answers from the same moment is zero or at least three people. A test checks this across thousands of overlapping queries: [blocks.ts](apps/api/src/lib/blocks.ts), [blocks.test.ts](apps/api/test/blocks.test.ts).
- **No wallet address is ever sent to another user.**
- **Rooms never show a place.** Otherwise someone could invite you into a room with two accounts of their own and read your area off its map.
- **Alerts and the widget are worked out on the phone.** The server never learns who wants them.
- **Ghost mode** takes you off the map, and **Delete my data** removes everything stored about you.

```mermaid
flowchart LR
  P["Exact position"] -- "stays on the phone" --> H["H3 hexagon<br/>about 5 km²"]
  H --> S{"At least 3 verified<br/>people there?"}
  S -- no --> L["Wait for a larger hexagon,<br/>or show nothing"]
  S -- yes --> B["One fixed group,<br/>always counted together"]
  B --> M["A glow"]
```

What remains: someone watching one area over time can see a count change after a buy. Counts are cached for a minute, and time windows move in ten-minute steps, to make that harder.

## Engineering notes

Things that cost us time, so they do not have to cost you yours:

- **Android blocks the network until your app is back in front.** A wallet call resolves about 0.1 s too early, so the next request fails, and only in release builds. [foreground.ts](apps/mobile/src/wallet/foreground.ts) waits first.
- **One wallet opening instead of two.** The sign-in request is issued without an address, the wallet fills in the account, and the server binds the two.
- **MapLibre animates one height per layer.** The hexagons rise in short-lived layers that hand over to three permanent ones: [heat-layers.tsx](apps/mobile/src/map/heat-layers.tsx).
- **A widget is not React Native.** It is drawn as one SVG whose hexagons are placed by a small layout function with its own tests, from 180 × 110 dp to 420 × 260 dp: [field.ts](apps/mobile/src/glance/field.ts).
- **Unknown is not zero.** Every optional field from outside is parsed on its own. A value we do not have is left out of the screen, never filled in.

## API

Base URL: `https://thermal-api-production-898c0ea1.up.railway.app/v1`. Errors are always `{ "error": { "code", "message" } }`.

| Route | Sign-in | What |
|---|---|---|
| `GET /health` | | Status |
| `POST /auth/nonce`, `POST /auth/verify` | | Sign In With Solana |
| `GET /heat?scope=near\|all\|room&window=1h\|24h\|7d` | for rooms | Hexagons and hot tokens |
| `GET /heat/top?cell=` | | Three hottest near a hexagon |
| `GET /token/{mint}` | | Price, chart, local buyers, safety |
| `GET /trending` | | Trending pools on Solana |
| `POST /presence` | yes | Check in with one hexagon, at most every 2 minutes |
| `GET`, `PATCH`, `DELETE /me` | yes | Profile, ghost mode, delete everything |
| `POST /rooms`, `GET /rooms/{code}`, `POST /rooms/{code}/join`, `POST /rooms/{id}/leave` | yes | Event rooms |
| `GET /wallet/balances`, `POST /swap/order`, `POST /swap/execute` | yes | Buying |

```bash
curl "https://thermal-api-production-898c0ea1.up.railway.app/v1/heat?scope=all&window=7d"
```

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

**3. Website**: any static file server in `apps/site`.

### .env.example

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

## Tests

730 automated tests run on every push, together with type checks and a scan for leaked secrets.

```bash
cd packages/shared && npm install && npm test   #  98: heat, k-anonymity, safety rules, net buys
cd apps/api && npm test                         # 295: every route against a real Postgres (PGlite)
cd apps/mobile && npm test                      # 337: screens, wallet and buy flows, map, widget, alerts
```

On Windows, start the tests from a path with a capital drive letter (`C:\`), or Vitest loads itself twice.

## Built during the hackathon

Thermal was started on 11 December 2026 for Long Tail, from the official Solana Mobile `expo-kit-minimal` template. The [first commit](https://github.com/Prashant-Mishra-12569/thermal/commit/cd540a2) is the untouched template. Everything else was built after it.

**dApp Store ready:** signed release APK with its own key, package id, icon, banner, screenshots, listing text, [privacy policy](https://getthermal.pages.dev/privacy) and [terms](https://getthermal.pages.dev/terms) are prepared in [dapp-store](dapp-store/README.md).

## License and credits

MIT. Template files in `apps/mobile` keep their [original license](apps/mobile/LICENSE).

Market data powered by CoinGecko API. On-chain data by GeckoTerminal. Maps © OpenStreetMap contributors, tiles by OpenFreeMap. Swaps by Jupiter. Not financial advice.
