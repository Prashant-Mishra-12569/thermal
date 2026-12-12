/** The part of expo-secure-store this app needs. */
export interface SecureStorage {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
  deleteItemAsync(key: string): Promise<void>
}

export interface TokenStore {
  get(): Promise<string | null>
  set(token: string): Promise<void>
  clear(): Promise<void>
}

const KEY = 'thermal.jwt'

/**
 * Keeps the session token in secure storage, with a copy in memory.
 * Storage can fail (a keystore reset, for example). That should cost a sign-in on the next launch, not a crash now.
 */
export function createTokenStore(storage: SecureStorage): TokenStore {
  let cached: string | null | undefined

  return {
    async get() {
      if (cached !== undefined) return cached
      const stored = await storage.getItemAsync(KEY).catch(() => null)
      // A sign-in may have finished while storage was being read.
      if (cached === undefined) cached = stored
      return cached
    },
    async set(token) {
      cached = token
      await storage.setItemAsync(KEY, token).catch(() => undefined)
    },
    async clear() {
      cached = null
      await storage.deleteItemAsync(KEY).catch(() => undefined)
    },
  }
}
