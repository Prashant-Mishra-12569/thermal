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
      (await read(Location.Accuracy.Low, 7_000)) ??
      // Emulators, and phones without network location, only have GPS. Android still blurs the answer,
      // because the app only has permission for the rough area.
      (await read(Location.Accuracy.High, 20_000))
    if (!position) return { status: 'unavailable' }
    return { status: 'ok', cell: latLngToCell(position.coords.latitude, position.coords.longitude, AREA_RES) }
  } catch {
    // Location is switched off on the phone, or there is no signal.
    return { status: 'unavailable' }
  }
}

async function read(accuracy: Location.Accuracy, timeout: number): Promise<Location.LocationObject | null> {
  const position = Location.getCurrentPositionAsync({ accuracy }).catch(() => null)
  return Promise.race([position, new Promise<null>((resolve) => setTimeout(() => resolve(null), timeout))])
}
