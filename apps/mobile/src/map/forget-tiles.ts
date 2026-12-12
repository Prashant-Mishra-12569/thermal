import { OfflineManager } from '@maplibre/maplibre-react-native'

/** Deletes the map pictures the phone keeps for speed. They load again when needed. */
export const forgetTiles = () => OfflineManager.clearAmbientCache().catch(() => undefined)
