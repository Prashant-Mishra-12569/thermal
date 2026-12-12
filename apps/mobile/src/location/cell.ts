import * as Location from 'expo-location'
import { latLngToCell } from 'h3-js'

/** About 5 km². The app never shares anything finer. */
export const AREA_RES = 7

export type AreaResult = { status: 'ok'; cell: string } | { status: 'denied' } | { status: 'unavailable' }

/**
 * The hexagon this phone is in. The position is turned into a hexagon here and then dropped:
 * it is never stored, logged or sent.
 */
export async function getMyCell({ ask }: { ask: boolean }): Promise<AreaResult> {
  try {
    const permission = ask
      ? await Location.requestForegroundPermissionsAsync()
      : await Location.getForegroundPermissionsAsync()
    if (!permission.granted) return { status: 'denied' }
    const position =
      (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })) ??
      (await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }), 15_000))
    if (!position) return { status: 'unavailable' }
    return { status: 'ok', cell: latLngToCell(position.coords.latitude, position.coords.longitude, AREA_RES) }
  } catch {
    // Location is switched off on the phone, or there is no signal.
    return { status: 'unavailable' }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])
}
