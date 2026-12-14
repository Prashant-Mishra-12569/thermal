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
<img src="https://img.shields.io/badge/tests-864-1f9d6b" alt="864 tests">
<img src="https://img.shields.io/badge/Android-7%2B-15120f" alt="Android 7 or newer">
<img src="https://img.shields.io/badge/Solana-mainnet-e8336b" alt="Solana mainnet">
<img src="https://img.shields.io/badge/license-MIT-6b645c" alt="MIT">
</p>

<table>
<tr>
<td><img src="docs/screenshots/crowd.webp" alt="SKR: 39 of 150 Seeker owners bought it this week, 31 still have it. One hexagon for each owner asked"></td>
<td><img src="docs/screenshots/copies.webp" alt="Three coins are called SKR. The one real people bought is on top"></td>
<td><img src="docs/screenshots/coins.webp" alt="My coins: Seeker owners are leaving ZEC and coming in to SKR and JUP"></td>
<td><img src="docs/screenshots/token.webp" alt="JUP as a hexagon: five sides are solid, the Owners side breaks away"></td>
<td><img src="docs/screenshots/buy.webp" alt="Buying 10 dollars of JUP with SOL through Jupiter"></td>
</tr>
<tr align="center"><td>Ask: who bought it, who kept it</td><td>The real one among its copies</td><td>Who is leaving</td><td>Safety at a glance</td><td>Buy</td></tr>
<tr>
<td><img src="docs/screenshots/map.webp" alt="The map, with a search field and the list of what Seeker owners are buying"></td>
<td><img src="docs/screenshots/widget-hottest.webp" alt="Home screen with the small widget: SKR, 9 of 150 Seeker owners bought it today"></td>
<td><img src="docs/screenshots/widget-heat.webp" alt="Home screen with the wide widget: SKR and JUP as glowing hexagons"></td>
<td><img src="docs/screenshots/widget-coins.webp" alt="Home screen with the widget of people coming and going, one hexagon for each"></td>
<td><img src="docs/screenshots/room.webp" alt="An event room as a ticket with a QR code"></td>
</tr>
<tr align="center"><td>Map</td><td>Widget: hottest coin</td><td>Widget: heat near you</td><td>Widget: coming and going</td><td>Event rooms</td></tr>
</table>

Every number in these pictures is live data from 12 and 13 December 2026. Nothing in Thermal is mocked.

## Contents

[The idea](#the-idea) · [Try it in two minutes](#try-it-in-two-minutes) · [Why only on a phone](#why-only-on-a-phone) · [How Coingecko API is used](#how-coingecko-api-is-used) · [How Solana Mobile is used](#how-solana-mobile-is-used) · [Architecture](#architecture) · [Privacy by design](#privacy-by-design) · [Engineering notes](#engineering-notes) · [API](#api) · [Run it yourself](#run-it-yourself) · [Tests](#tests)

## The idea

Crypto feeds show what people *say*. Thermal shows what verified people around you actually *buy*, and how many of them still hold it.

- **Ask the Seekers.** Someone pushes a coin on X or Telegram. Tap Share, pick Thermal, and see "39 of 150 Seeker owners bought it, 31 still have it", one hexagon for each person asked. Other checkers ask whether a coin is a scam. Thermal asks whether real people, verified by their Genesis Token, put money in and kept it.
- **My coins.** Everyone shouts when to buy. Thermal tells you when real people leave: your own coins next to what the crowd does with them, what they paid compared with you, and an alert when more of them sell than buy.
- **A map of real buying.** Each glowing hexagon is a group of at least three verified people nearby. Warmer and taller means more of them bought something recently.
- **A safety check you can see.** Every token is one hexagon with six sides. Sound sides stay solid. Problem sides run hot and break away, so trouble is visible before you read anything.
- **Buy in one hold.** Pay with SOL, USDC or SKR, hold the button, approve in your own wallet. At most $100 at a time.
- **Event rooms.** Scan a QR code, open a link or tap an NFC sticker, and see only what the people in that room are buying.
- **On your home screen.** Three widgets to choose from, each shown live before you add it. One large number for the hottest coin. A thermal picture of the top three. And the people who come and go, one hexagon for each person: sold to the left, bought to the right. An alert tells you when three or more people near you buy the same thing.

## Try it in two minutes

No Seeker and no funds needed. This path was tested from a clean install on an Android 15 emulator.

1. Install [`thermal.apk`](https://github.com/Prashant-Mishra-12569/thermal/releases/latest/download/thermal.apk) on a phone, or [`thermal-emulator.apk`](https://github.com/Prashant-Mishra-12569/thermal/releases/latest/download/thermal-emulator.apk) on an x86_64 emulator. You also need Phantom, Solflare or the Fake Wallet: `npx solana-mobile@latest device install fakewallet`.
2. Share your rough area, or pick a city. Connect the wallet: **one approval connects and signs you in.** With your area shared, tap **Open the map** to see what is bought near you: from then on your buys count there for 24 hours.
3. Open **All Seekers**. While Thermal is young, this list shows the public trades of 250 randomly sampled Seeker owners, live from CoinGecko and labelled as a sample.
4. Tap **Ask about a coin** and paste any link, or type `SKR`: three coins use that name, and the one real people bought is on top. Outside the app, use **Share** on a post, or select text and choose **Ask the Seekers**.
5. Tap a token and read its hexagon, then **Buy** for a live Jupiter quote. An empty wallet is told exactly what is missing.
6. Tap **+ Room** and start one. In Settings, turn on alerts and open **Home screen widgets** to pick one.

No Android at hand? The [website](https://getthermal.pages.dev) runs the same live list, the same question box and the same safety check.

## Why only on a phone

| The phone has | Thermal uses it for |
|---|---|
| Approximate location | Your hexagon, about 5 km² wide. It is worked out on the phone; the exact position never leaves it. The app cannot even ask for precise location |
| A wallet, through Seeker Connect and Mobile Wallet Adapter | Sign in with one approval, and sign every buy yourself |
| A Seeker Genesis Token | Proof that a real Seeker owner is behind a wallet |
| The share menu and the menu of selected text | Ask about a coin from inside X, Telegram, Chrome or any other app |
| A home screen | Three widgets, in light and dark: the hottest coin, heat near you, and my coins. Drawn on the phone from a few hundred small shapes ([glance](apps/mobile/src/glance)) |
| Background work and notifications | The phone itself looks around every 15 minutes and raises the alert. There is no push token, and no server that knows who wants alerts |
| Camera | Scans the QR code of an event room |
| NFC | Tap a sticker that holds a room link. Android opens Thermal in the room, without any extra permission |
| Haptics | Hold to buy, with ticks you can feel |

## How Coingecko API is used

CoinGecko is the engine. Without it there is no heat, no safety check and no price. Sixteen endpoints:

| Endpoint | What it powers | Where in code |
|---|---|---|
| `/onchain/networks/solana/wallets/{address}/trades` | **The heat:** what each verified wallet bought. Also the "Verified wallet" check at sign-in, and **"What Seeker owners are buying":** 250 random Genesis Token holders, found on chain and read every 45 minutes | [ingest.ts](apps/api/src/jobs/ingest.ts), [pulse.ts](apps/api/src/jobs/pulse.ts), [tier.ts](apps/api/src/services/tier.ts), [buys.ts](packages/shared/src/buys.ts) |
| `/onchain/wallets/{address}/balances` | **"Still holding":** what buyers have left, compared with what they bought. And **My coins** | [holdings.ts](apps/api/src/jobs/holdings.ts), [coins.ts](apps/api/src/services/coins.ts) |
| `/onchain/wallets/{address}/pnl` | What you paid for a coin, next to what the crowd paid | [coins.ts](apps/api/src/services/coins.ts) |
| `/onchain/search/pools` | Ask: every coin that uses a name | [ask.ts](apps/api/src/services/ask.ts) |
| `/onchain/networks/solana/pools/multi/{addresses}` | Ask: the coin behind a pool link | [ask.ts](apps/api/src/services/ask.ts) |
| `/coins/{id}` | Ask: the Solana address behind a CoinGecko page | [ask.ts](apps/api/src/services/ask.ts) |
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

### Asking about a coin

```mermaid
flowchart TB
  A["Share a post, select text,<br/>paste a link, type a name"] --> B["On the phone: pick out addresses,<br/>links and $names. Nothing else is sent"]
  B --> C{"What is it?"}
  C -- "post on X or Telegram" --> P["Open the public post,<br/>unfold its short links"] --> C
  C -- "DexScreener link" --> D["Their lookup: the link has<br/>lost its capital letters"]
  C -- "CoinGecko page" --> E["/coins/{id}"]
  C -- "address" --> F{"Token or pool?"}
  F -- pool --> G["pools/multi"]
  C -- "only a name" --> H["search/pools:<br/>every coin with that name"]
  D & E & G --> T["The coin"]
  F -- token --> T
  H --> R["Order by real buyers, then CoinGecko<br/>listing, and only then volume"] --> T
  T --> X["X of 250 bought it, Y still have it,<br/>Z sold today, and the safety check"]
```

### What we learned from the data

- **`kind` is the pool's view, not the wallet's.** The same swap direction shows up as both "buy" and "sell", and one swap can be several rows. Thermal adds up what went in and out of the wallet per transaction instead. On 1,440 real transactions the simple filter counted 10 buys that were not buys and missed 10 that were, against 401 correct ones.
- **"Top 10 wallets" are mostly not wallets.** We looked up the ten largest accounts of 217 Solana tokens on chain. A plain 60% rule called 38 of 60 established tokens risky. Much of that supply sits in staking programs, locks and shared vaults, so Thermal judges ordinary wallets and names the rest separately.
- **"Can you sell it?" needs a real answer.** The honeypot field was unknown for 212 of those 217 tokens, so Thermal also reads what the token's own settings allow and asks Jupiter what selling $10 would bring in right now.
- **Volume does not tell a coin from its copies.** Search for `SKR` and a copy comes first, with more trading and $19.8 million of made-up liquidity. 39 of our 150 Seeker owners bought the real one this week, and hardly anyone a copy. People are harder to fake than numbers, so they decide the order.
- **An empty wallet is not a sale.** Comparing balances alone called 22 of 36 SKR buyers sellers. Most had moved their coins to stake them. Thermal now counts a sale only when CoinGecko shows one, and finds that 31 of 39 still have it.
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
  S->>C: Genesis Token? SKR? A real trading history?
  C-->>S: Tier
  S-->>A: Session for 7 days, tier
```

Wallets without `signIn` fall back to signing the same text as a message.

| Check | How | Weight |
|---|---|---|
| Verified Seeker | Holds a Seeker Genesis Token no other Thermal wallet has used | 1.0 |
| Verified wallet | At least 3 trades of $5 or more in the last 30 days, spread over a week | 0.5 |
| Newcomer | A new wallet whose first SOL came from an exchange | 0.25 |
| Explorer | Anyone else. Sees everything, adds no heat | 0 |

A wallet needs one of these checks to count, and only its strongest one counts: the weights are never added up.

**One person, one count.** After sign-in the server looks up, on Solana, who sent the wallet its first SOL. An address with 1,000 or more transactions in the last 24 hours is treated as an exchange. Wallets whose first SOL came from the same personal wallet, or where one sent another its first SOL, count as one person, as strong as the best wallet among them. Ten wallets filled from one wallet are one person, not ten: [people.ts](apps/api/src/services/people.ts), [funding.ts](apps/api/src/services/funding.ts).

**Faking a glow.** A place or a token lights up with at least three people *and* a total weight of 2, where all newcomers together add at most 1. Three Seeker owners are enough, and so are two traders and one Seeker owner, or one Seeker owner and four newcomers. Three traders are not, and newcomers alone never are, however many: [blocks.ts](apps/api/src/lib/blocks.ts), [heat.ts](packages/shared/src/heat.ts).

**Share to see.** Only people who share their rough area see what is bought near them and where it glows on the map. Everyone else, including anyone who only picks a city, sees what Seeker owners buy everywhere, without places. The first time, the app says it plainly: once you open the map, your buys count in your area for the next 24 hours. Turning on ghost mode does not end that early. It closes the map at once and keeps it closed for 24 hours, so nobody can look, hide, and buy the same coin unseen. The server checks all of this on every request, not the app: [map.ts](apps/api/src/db/map.ts), [routes/heat.ts](apps/api/src/routes/heat.ts).

**What this does not stop.** Someone who withdraws to each of their wallets separately from an exchange, and trades with every one of them for a month, still counts once per wallet. Only the Genesis Token, one per Seeker phone, makes that expensive. That is why a Seeker owner weighs most. Someone can also look with one wallet and buy with another, or delete their data after looking, since deleting really deletes.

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
  S->>S: Signed by this wallet? Never sent before? Same message, or still exactly our buy?
  S->>J: Execute once (a wallet's guarded copy goes to Solana instead)
  S-->>A: Done, or failed, or "we are not sure yet"
```

Some wallets, Phantom among them, add their own safety checks and network fee to a transaction before they sign it, so it comes back changed. Thermal accepts such a copy only when it is still exactly the buy it issued: the same steps in the same order with the same accounts and data, your wallet the only signer and fee payer, nothing added but [Lighthouse](https://docs.phantom.com/developer-powertools/lighthouse) checks and a network fee under 0.005 SOL. Jupiter only takes the transaction it built, so the server sends that copy to Solana itself, only after Solana's own check says it would go through, and repeats that same copy until it lands or expires. It can land only once. Anything else is refused and nothing is sent. The server never holds funds and never signs.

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
    J["Jobs<br/>trades every 5 min<br/>sample every 45 min<br/>balances every 30 min"]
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
| [apps/mobile](apps/mobile) | The Android app. Native, from the official Solana Mobile template | 377 tests |
| [apps/api](apps/api) | The server. No framework beyond Hono, plain SQL migrations | 375 tests |
| [packages/shared](packages/shared) | Pure logic used by both: heat, k-anonymity, safety rules, net buys and sells, clues in a text | 112 tests |
| [apps/site](apps/site) | The website. No build step, no tracker, strict content policy | |

## Privacy by design

- **The phone sends a hexagon, never a position.** Precise and background location are blocked in the app's manifest.
- **Nothing about fewer than three people is ever shown:** no hexagon, no token, no count.
- **Comparing views does not help either.** People are placed in fixed groups of at least three that are only ever counted together, so the difference between any two answers from the same moment is zero or at least three people. A test checks this across thousands of overlapping queries: [blocks.ts](apps/api/src/lib/blocks.ts), [blocks.test.ts](apps/api/test/blocks.test.ts).
- **No wallet address is ever sent to another user.**
- **Rooms never show a place.** Otherwise someone could invite you into a room with two accounts of their own and read your area off its map.
- **Alerts and the widget are worked out on the phone.** The server never learns who wants them.
- **A shared message stays yours.** The phone picks out coin addresses, links and names, and sends only those: [ask.ts](packages/shared/src/ask.ts).
- **Your own coins are looked at and forgotten.** They are kept in memory for five minutes and never stored.
- **Ghost mode** takes you off the map. If you opened the map near you in the last 24 hours, your buys keep counting in your last area until those 24 hours end. **Delete my data** removes everything stored about you at once.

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
- **A widget is not React Native.** Each one is drawn as one SVG whose hexagons are placed by a small layout function with its own tests, up to 420 × 260 dp: [field.ts](apps/mobile/src/glance/field.ts), [ember.ts](apps/mobile/src/glance/ember.ts), [flow.ts](apps/mobile/src/glance/flow.ts). The screen that offers them runs the same code, so a preview never lies.
- **Sharing to the app without a library.** Ten lines in the activity turn shared or selected text into a link to the Ask screen, so it works the same whether the app was open or not: [with-share.js](apps/mobile/plugins/with-share.js).
- **The server opens strangers' links without trusting them.** Only five fixed sites, addresses rebuilt from checked parts, no redirects followed, answers cut off. Tests throw metadata addresses, look-alike domains and path tricks at it: [ask.ts](apps/api/src/services/ask.ts).
- **Rate limits do not believe `X-Forwarded-For`.** Anyone can send that header. We tried it on our own live server.
- **Unknown is not zero.** Every optional field from outside is parsed on its own. A value we do not have is left out of the screen, never filled in.

## API

Base URL: `https://thermal-api-production-898c0ea1.up.railway.app/v1`. Errors are always `{ "error": { "code", "message" } }`.

| Route | Sign-in | What |
|---|---|---|
| `GET /health` | | Status |
| `POST /auth/nonce`, `POST /auth/verify` | | Sign In With Solana |
| `GET /heat?scope=near\|all\|room&window=1h\|24h\|7d` | for nearby and rooms | Hexagons and hot tokens. Without an open map: no places and nothing nearby, with `locked` saying why |
| `GET /map/access`, `POST /map/open` | yes | Share to see: opening counts your buys in your area for 24 hours |
| `GET /heat/top?cell=` | | Three hottest near a hexagon |
| `GET /token/{mint}` | | Price, chart, local buyers, safety |
| `GET /trending` | | Trending pools on Solana |
| `POST /ask` | | Finds the coins in a link, post, address or name, and what people did with them |
| `GET /crowd` | | What people are buying and leaving, last 24 hours |
| `GET /me/coins` | yes | Your coins next to the crowd |
| `POST /presence` | yes | Check in with one hexagon, at most every 2 minutes |
| `GET`, `PATCH`, `DELETE /me` | yes | Profile, ghost mode, delete everything |
| `POST /rooms`, `GET /rooms/{code}`, `POST /rooms/{code}/join`, `POST /rooms/{id}/leave` | yes | Event rooms |
| `GET /wallet/balances`, `POST /swap/order`, `POST /swap/execute` | yes | Buying |

```bash
curl "https://thermal-api-production-898c0ea1.up.railway.app/v1/heat?scope=all&window=7d"

curl -X POST -H "content-type: application/json" -d '{"text":"$SKR"}' \
  https://thermal-api-production-898c0ea1.up.railway.app/v1/ask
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

864 automated tests run on every push, together with type checks and a scan for leaked secrets.

```bash
cd packages/shared && npm install && npm test   # 112: heat, k-anonymity, safety rules, net buys, clues
cd apps/api && npm test                         # 375: every route against a real Postgres (PGlite)
cd apps/mobile && npm test                      # 377: screens, wallet and buy flows, asking, map, widgets, alerts
```

On Windows, start the tests from a path with a capital drive letter (`C:\`), or Vitest loads itself twice.

## Built during the hackathon

Thermal was started on 11 December 2026 for Long Tail, from the official Solana Mobile `expo-kit-minimal` template. The [first commit](https://github.com/Prashant-Mishra-12569/thermal/commit/cd540a2) is the untouched template. Everything else was built after it.

**dApp Store ready:** signed release APK with its own key, package id, icon, banner, screenshots, listing text, [privacy policy](https://getthermal.pages.dev/privacy) and [terms](https://getthermal.pages.dev/terms) are prepared in [dapp-store](dapp-store/README.md).

## License and credits

MIT. Template files in `apps/mobile` keep their [original license](apps/mobile/LICENSE).

Market data powered by CoinGecko API. On-chain data by GeckoTerminal. Maps © OpenStreetMap contributors, tiles by OpenFreeMap. Swaps by Jupiter. Not financial advice.
