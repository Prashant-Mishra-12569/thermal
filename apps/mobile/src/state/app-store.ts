import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { HeatScope, HeatWindow, Me, Room, Tier } from '@/src/api/schemas'
import type { Told } from '@/src/glance/spike'
import { useSaved } from '@/src/saved/store'

/** Where the map looks. `shared` is the user's own rough area, `city` is only for looking around. */
export interface Area {
  source: 'shared' | 'city'
  cell: string
  name?: string
}

export interface Session {
  address: string
  tier: Tier
}

/** A buy that was sent but never confirmed. Kept on the phone, so closing the app can't hide it. */
export interface UnsureBuy {
  address: string
  mint: string
  symbol: string | null
  usd: number
  /** Null when the transaction has no known id yet. */
  signature: string | null
  /** Epoch ms when it was sent. */
  at: number
}

interface AppState {
  onboarded: boolean
  area: Area | null
  session: Session | null
  ghost: boolean
  /** Holds SKR, as the server saw it. */
  skr: boolean
  /** How big an area the user counts in: 7 is a neighbourhood, 6 a city. */
  areaRes: Me['areaRes']
  /** The room the user is in. */
  room: Room | null
  scope: HeatScope
  window: HeatWindow
  unsureBuy: UnsureBuy | null
  /** Whether the phone looks for heat in the background. 'unset' until the user was asked. */
  alerts: 'unset' | 'on' | 'off'
  /** Alerts of the last day, so nobody hears the same thing twice. */
  told: Told[]
  /** When the phone last looked at the user's own coins, in epoch ms. */
  coinsAt: number
  /** Read the notice that opening the nearby map counts their buys there for 24 hours, and agreed. */
  mapAgreed: boolean
  finishOnboarding(): void
  setArea(area: Area): void
  signedIn(session: Session): void
  signedOut(): void
  /** The server's answer about the signed-in user. */
  applyMe(me: Me): void
  /** Entering a room also shows it. */
  setRoom(room: Room | null): void
  setScope(scope: HeatScope): void
  setWindow(window: HeatWindow): void
  setUnsureBuy(buy: UnsureBuy | null): void
  setAlerts(alerts: 'on' | 'off'): void
  setTold(told: Told[]): void
  setCoinsAt(at: number): void
  agreeToMap(): void
  forgetEverything(): void
}

/** What belongs to whoever is signed in. */
const SIGNED_OUT = { session: null, ghost: false, skr: false, areaRes: 7, room: null, mapAgreed: false } as const

const outsideRoom = (scope: HeatScope): HeatScope => (scope === 'room' ? 'near' : scope)

export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      onboarded: false,
      area: null,
      ...SIGNED_OUT,
      scope: 'near',
      window: '24h',
      unsureBuy: null,
      alerts: 'unset',
      told: [],
      coinsAt: 0,
      finishOnboarding: () => set({ onboarded: true }),
      setArea: (area) => set({ area }),
      signedIn: (session) => {
        // Another wallet: start clean.
        if (get().session && get().session?.address !== session.address) get().signedOut()
        set({ session })
      },
      signedOut: () => {
        set(({ scope }) => ({ ...SIGNED_OUT, scope: outsideRoom(scope) }))
        useSaved.getState().forget()
      },
      // A late answer about someone who has left is ignored.
      applyMe: ({ wallet, tier, ghost, areaRes, flairs, rooms }) =>
        set(({ session, scope }) => {
          if (session?.address !== wallet) return {}
          const room = rooms[0] ?? null
          return {
            session: { ...session, tier },
            ghost,
            areaRes,
            skr: flairs.skr,
            room,
            scope: room ? scope : outsideRoom(scope),
          }
        }),
      setRoom: (room) => set(({ scope }) => ({ room, scope: room ? 'room' : outsideRoom(scope) })),
      setScope: (scope) => set({ scope }),
      setWindow: (window) => set({ window }),
      setUnsureBuy: (unsureBuy) => set({ unsureBuy }),
      setAlerts: (alerts) => set({ alerts }),
      setTold: (told) => set({ told }),
      setCoinsAt: (coinsAt) => set({ coinsAt }),
      agreeToMap: () => set({ mapAgreed: true }),
      forgetEverything: () => {
        get().signedOut()
        set({ area: null, unsureBuy: null, alerts: 'unset', told: [], coinsAt: 0 })
      },
    }),
    { name: 'thermal.app', version: 1, storage: createJSONStorage(() => AsyncStorage) },
  ),
)
