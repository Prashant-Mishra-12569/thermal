# dApp Store listing

Everything the [publishing portal](https://publish.solanamobile.com) asks for, ready to paste. Not submitted yet.

| Field | Value |
|---|---|
| App name (max 25) | Thermal |
| Short description (max 50) | What Seeker owners near you are buying, live |
| Package name | `me.prashantx.thermal` |
| Website | https://getthermal.pages.dev |
| Privacy policy | https://getthermal.pages.dev/privacy |
| Terms of use | https://getthermal.pages.dev/terms |
| Support and contact email | prashantdefi@gmail.com |

## Long description

Thermal is a calm map of what real people around you are buying on Solana.

Each glowing hexagon is a group of at least three verified people. Seeker owners are verified with their Seeker Genesis Token. Warmer and taller means more of them bought something recently.

Someone sends you a coin on X or Telegram? Tap Share, pick Thermal, and see how many of 250 real Seeker owners bought it and how many still have it. My coins does the same for what you own, and tells you when people start to leave.

Tap a token and see it as one hexagon. Problem sides run hot and break away: can you sell it, can more be made, who holds it, how much money is in it, how long has it been trading, is the price running wild. Plain words, with data by CoinGecko and GeckoTerminal.

Like what you see? Hold the button to buy with SOL, USDC or SKR through Jupiter, and approve it in your own wallet. Thermal never holds your money or your keys.

At an event? Scan a QR code or tap a sticker to join its room and see what the people there are buying. At home, pick one of three widgets: the hottest coin, heat near you, or the people who come and go, and an alert tells you when three or more people nearby buy the same one.

Your spot stays yours. Your phone only shares a hexagon about 5 km² wide, never your position. Groups smaller than three are never shown. Ghost mode takes you off the map at once.

Not financial advice.

## What's new

Ask the Seekers: share any post or link to Thermal and see whether real people bought the coin. My coins: what the crowd does with the coins you own, with an alert when people leave. Three new widgets: choose the one you like, with a live preview.

## Assets

| File | Size |
|---|---|
| `assets/icon-512.png` | 512 × 512, no transparency |
| `assets/banner-1200x600.png` | 1200 × 600 |
| `assets/screenshots/` | 6 images, 1350 × 2400 (9:16) |

## Release

- Signed APK with its own key, only used for this store. Build: `assembleRelease` with `THERMAL_KEYSTORE_PROPERTIES` set (see [with-release-signing.js](../apps/mobile/plugins/with-release-signing.js)).
- `versionCode` and `version` live in [app.json](../apps/mobile/app.json). Raise both for every update.
- Before the first submission, the publisher has to pass an identity check and connect a wallet kept only for publishing.
