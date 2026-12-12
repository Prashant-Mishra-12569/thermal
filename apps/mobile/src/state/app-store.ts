import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { HeatScope, HeatWindow, Tier } from '@/src/api/schemas'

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

interface AppState {
  onboarded: boolean
  area: Area | null
  session: Session | null
  ghost: boolean
  scope: HeatScope
  window: HeatWindow
  finishOnboarding(): void
  setArea(area: Area): void
  signedIn(session: Session): void
  signedOut(): void
  setGhost(ghost: boolean): void
  setScope(scope: HeatScope): void
  setWindow(window: HeatWindow): void
  forgetEverything(): void
}

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      onboarded: false,
      area: null,
      session: null,
      ghost: false,
      scope: 'near',
      window: '24h',
      finishOnboarding: () => set({ onboarded: true }),
      setArea: (area) => set({ area }),
      signedIn: (session) => set({ session }),
      signedOut: () => set({ session: null, ghost: false }),
      setGhost: (ghost) => set({ ghost }),
      setScope: (scope) => set({ scope }),
      setWindow: (window) => set({ window }),
      forgetEverything: () => set({ session: null, ghost: false, area: null }),
    }),
    { name: 'thermal.app', version: 1, storage: createJSONStorage(() => AsyncStorage) },
  ),
)
