import AsyncStorage from '@react-native-async-storage/async-storage'
import { cellToLatLng, greatCircleDistance } from 'h3-js'
import { z } from 'zod'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { heatSchema, tokenBundleSchema, trendingSchema, type TokenBundle, type Trending } from '@/src/api/schemas'

const MAX_HEAT = 6
const MAX_TOKENS = 12
/** People leave the map after a day, so a saved map does not live longer. */
export const MAX_AGE_MS = 24 * 3600_000
/** A map saved this close by is still worth showing. */
const NEARBY_KM = 15

/** `at` is the phone's time in epoch ms when we received it. */
const heatEntry = z.object({
  at: z.number(),
  scope: z.enum(['near', 'all']),
  window: z.enum(['1h', '24h', '7d']),
  cell: z.string().nullable(),
  zoom: z.number(),
  data: heatSchema,
})
const tokenEntry = z.object({ at: z.number(), data: tokenBundleSchema })
const trendingEntry = z.object({ at: z.number(), data: trendingSchema })

export type SavedHeat = z.infer<typeof heatEntry>
export type HeatView = Pick<SavedHeat, 'scope' | 'window' | 'cell' | 'zoom'>

interface Saved {
  /** Newest first. */
  heat: SavedHeat[]
  tokens: z.infer<typeof tokenEntry>[]
  trending: z.infer<typeof trendingEntry> | null
}

interface SavedState extends Saved {
  keepHeat(entry: SavedHeat): void
  keepToken(bundle: TokenBundle): void
  keepTrending(trending: Trending): void
  forget(): void
}

const NOTHING: Saved = { heat: [], tokens: [], trending: null }

const addHeat = (list: SavedHeat[], entry: SavedHeat) =>
  [
    entry,
    ...list.filter(
      (h) => h.scope !== entry.scope || h.window !== entry.window || h.cell !== entry.cell || h.zoom !== entry.zoom,
    ),
  ].slice(0, MAX_HEAT)

const addToken = (list: Saved['tokens'], entry: Saved['tokens'][number]) =>
  [entry, ...list.filter((t) => t.data.token.mint !== entry.data.token.mint)].slice(0, MAX_TOKENS)

/**
 * The last map and the last opened tokens, so the app opens with something to show, also without a network.
 * Only what the heat and token endpoints return. Never balances, quotes, orders or anything else about a wallet.
 */
export const useSaved = create<SavedState>()(
  persist(
    (set) => ({
      ...NOTHING,
      keepHeat: (entry) => set((s) => ({ heat: addHeat(s.heat, entry) })),
      // The local count depends on the area and window, so only the token itself is kept.
      keepToken: (bundle) =>
        set((s) => ({
          tokens: addToken(s.tokens, {
            at: Date.now(),
            data: { ...bundle, local: { buyers: null, trend: null, area: 'all' } },
          }),
        })),
      keepTrending: (data) => set({ trending: { at: Date.now(), data } }),
      forget: () => {
        set(NOTHING)
        useSaved.persist.clearStorage()
      },
    }),
    {
      name: 'thermal.saved',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ heat, tokens, trending }): Saved => ({ heat, tokens, trending }),
      // Anything that arrived while storage was being read is newer.
      merge: (stored, current) => {
        const old = readSaved(stored, Date.now())
        return {
          ...current,
          heat: [...current.heat].reverse().reduce(addHeat, old.heat),
          tokens: [...current.tokens].reverse().reduce(addToken, old.tokens),
          trending: current.trending ?? old.trending,
        }
      },
    },
  ),
)

/** Checks every entry on its own: an app update or a broken file must never stop the app from opening. */
export function readSaved(stored: unknown, now: number): Saved {
  const { heat, tokens, trending } = (stored ?? {}) as Partial<Record<keyof Saved, unknown>>
  const read = <T extends { at: number }>(schema: z.ZodType<T>, items: unknown): T[] =>
    (Array.isArray(items) ? items : []).flatMap((item) => {
      const { data } = schema.safeParse(item)
      return data && Math.abs(now - data.at) < MAX_AGE_MS ? [data] : []
    })
  return {
    heat: read(heatEntry, heat),
    tokens: read(tokenEntry, tokens),
    trending: read(trendingEntry, [trending])[0] ?? null,
  }
}

/** The saved map that answers the same question, at another zoom or from a nearby hexagon if needed. */
export function findHeat(saved: readonly SavedHeat[], view: HeatView): SavedHeat | undefined {
  const matches = saved.filter(
    (h) => h.scope === view.scope && h.window === view.window && (view.scope === 'all' || isNearby(h.cell, view.cell)),
  )
  return matches.find((h) => h.zoom === view.zoom && h.cell === view.cell) ?? matches[0]
}

function isNearby(a: string | null, b: string | null): boolean {
  if (a === b) return true
  return a !== null && b !== null && greatCircleDistance(cellToLatLng(a), cellToLatLng(b), 'km') < NEARBY_KM
}
