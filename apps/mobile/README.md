# Thermal mobile app

Android app built with Expo (React Native), started from the official Solana Mobile
[`expo-kit-minimal`](https://github.com/solana-mobile/templates) template. Wallet connection uses
[`@solana-mobile/seeker-connect-react-native`](https://www.npmjs.com/package/@solana-mobile/seeker-connect-react-native)
(`components/seeker-wallet-provider.tsx`) and transactions are built with [`@solana/kit`](https://www.npmjs.com/package/@solana/kit).

## Run

Mobile Wallet Adapter needs a development build, so Expo Go will not work.

```bash
npm install
npm run android   # builds and installs the dev build on a connected phone or emulator
```

## Test

```bash
npx tsc --noEmit
npx vitest run
```
