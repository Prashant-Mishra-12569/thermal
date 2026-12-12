import { SeekerConnect } from '@solana-mobile/seeker-connect-react-native'
import * as SecureStore from 'expo-secure-store'
import { AppConfig } from '@/constants/app-config'
import { createApiClient, createTokenStore } from '@/src/api'
import { createBuyer } from '@/src/buy/buy'
import { useApp } from '@/src/state/app-store'
import { createSeekerWallet, waitForForeground } from '@/src/wallet'

/** One of each for the whole app. */
export const tokens = createTokenStore(SecureStore)
export const api = createApiClient({ tokens, onSessionExpired: () => useApp.getState().signedOut() })
export const wallet = createSeekerWallet(SeekerConnect, { identity: AppConfig.identity })
export const buyer = createBuyer({
  wallet,
  api,
  waitForForeground,
  unsure: { get: () => useApp.getState().unsureBuy, set: (buy) => useApp.getState().setUnsureBuy(buy) },
})
