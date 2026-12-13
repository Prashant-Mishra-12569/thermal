import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { getWidgetInfo, requestPinWidget } from 'react-native-android-widget'
import { WIDGETS, type WidgetName } from './widget'

type Counts = Record<WidgetName, number>

/** How long a phone may take to put it on the home screen without asking anything. */
const PATIENCE_MS = 6000

const count = async (): Promise<Counts> =>
  Object.fromEntries(
    await Promise.all(WIDGETS.map(async (name) => [name, (await getWidgetInfo(name).catch(() => [])).length] as const)),
  ) as Counts

/** Adds exactly one widget, and knows which ones are on the home screen. */
export function useAddWidget() {
  const [onHome, setOnHome] = useState<Partial<Counts>>({})
  const [adding, setAdding] = useState<WidgetName | null>(null)
  const [refused, setRefused] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    let here = true
    const look = () => void count().then((counts) => here && setOnHome(counts))
    look()
    // Back from the question the phone asked: added or not, the next one can be chosen.
    const back = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      look()
      setAdding(null)
    })
    return () => {
      here = false
      back.remove()
      clearTimeout(timer.current)
    }
  }, [])

  async function add(name: WidgetName) {
    if (adding) return
    setAdding(name)
    setRefused(false)
    // Some home screens do not let an app ask.
    if (!(await requestPinWidget({ widgetName: name }).catch(() => false))) {
      setRefused(true)
      setAdding(null)
      return
    }
    // Others add it at once, without leaving the app.
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      void count().then(setOnHome)
      setAdding(null)
    }, PATIENCE_MS)
  }

  return { add, adding, onHome, refused }
}
