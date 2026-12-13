import * as BackgroundTask from 'expo-background-task'
import {
  AndroidImportance,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { getWidgetInfo, registerWidgetTaskHandler, requestWidgetUpdate } from 'react-native-android-widget'
import { copy } from '@/src/copy/strings'
import { api } from '@/src/services'
import { useApp } from '@/src/state/app-store'
import { colors } from '@/src/theme/tokens'
import { loadCoinsGlance, loadGlance, type Glance } from './glance'
import { findLeaving, findSpike, mayTell, recent } from './spike'
import { COINS_WIDGET, glanceWidget, WIDGETS } from './widget'

const TASK = 'thermal.look-around'
const CHANNEL = 'heat'
/** Minutes. The shortest Android allows; it may wait longer to save battery. */
const EVERY = 15

/** Without a screen the saved settings may not be back from storage yet. */
async function settings() {
  if (!useApp.persist.hasHydrated()) await useApp.persist.rehydrate()
  return useApp.getState()
}

/** What a widget has to show now. Null without an answer. */
export async function glanceNow(widget: string): Promise<Glance | null> {
  const { area, session } = await settings()
  if (widget === COINS_WIDGET) return loadCoinsGlance(api, session !== null, Date.now()).catch(() => null)
  return loadGlance(api, area?.cell, Date.now()).catch(() => null)
}

/** Every widget that is on the home screen. */
export async function refreshWidgets(): Promise<void> {
  for (const widgetName of WIDGETS) {
    if ((await getWidgetInfo(widgetName)).length === 0) continue
    const glance = await glanceNow(widgetName)
    // Nothing new: what is on the home screen says how old it is.
    if (!glance) continue
    await requestWidgetUpdate({
      widgetName,
      renderWidget: ({ width, height }) => glanceWidget(widgetName, { glance, height, width }),
    })
  }
}

/** Own coins change slowly, and looking costs two calls for everyone's plan. */
const COINS_EVERY_MS = 55 * 60_000

/** Whether real people are leaving a coin the user owns. At most one alert, and at most one look an hour. */
export async function lookForLeaving(now = new Date()): Promise<boolean> {
  const { alerts, told, session, coinsAt } = await settings()
  if (alerts !== 'on' || !session || !mayTell(told, now) || now.getTime() - coinsAt < COINS_EVERY_MS) return false
  useApp.getState().setCoinsAt(now.getTime())
  const coins = await api.coins().catch(() => null)
  const leaving = coins && findLeaving(coins, told, now.getTime())
  if (!leaving) return false
  await notify(leaving.title, leaving.body, `/token/${leaving.mint}`)
  useApp.getState().setTold([...recent(told, now.getTime()), { mint: leaving.key, at: now.getTime() }])
  return true
}

/**
 * Looks at the last hour around the user, and in their room, and shows at most one alert. It runs on the phone
 * with the rough area the phone already has, so no server ever needs to know who wants alerts.
 */
export async function lookForSpike(now = new Date()): Promise<boolean> {
  const { alerts, told, area, room } = await settings()
  if (alerts !== 'on' || !mayTell(told, now)) return false
  const places = [
    ...(room && room.endsAt * 1000 > now.getTime() ? [{ scope: 'room' as const, room: room.id, name: room.name }] : []),
    ...(area?.source === 'shared' ? [{ scope: 'near' as const, cell: area.cell, name: null }] : []),
  ]
  for (const { name, ...place } of places) {
    const heat = await api.heat({ ...place, window: '1h', zoom: 4 }).catch(() => null)
    const spike = heat && findSpike(heat, told, now.getTime(), name)
    if (!spike) continue
    await notify(spike.title, spike.body, `/token/${spike.mint}`)
    useApp.getState().setTold([...recent(told, now.getTime()), { mint: spike.mint, at: now.getTime() }])
    return true
  }
  return false
}

const openChannel = () =>
  setNotificationChannelAsync(CHANNEL, { name: copy.alerts.channel, importance: AndroidImportance.DEFAULT })

async function notify(title: string, body: string, url: string | null): Promise<void> {
  await openChannel()
  await scheduleNotificationAsync({
    content: { title, body, color: colors.heat3, data: url ? { url } : {} },
    trigger: { channelId: CHANNEL },
  })
}

/** Asks for permission and starts looking. False when the phone does not allow notifications. */
export async function turnOnAlerts(hello: { title: string; body: string }): Promise<boolean> {
  // Android 13 only asks once there is a channel.
  await openChannel()
  const { granted } = await requestPermissionsAsync()
  if (!granted) return false
  await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: EVERY })
  // So people see what an alert looks like, and that it works.
  await notify(hello.title, hello.body, null)
  return true
}

export async function turnOffAlerts(): Promise<void> {
  if (await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK)
}

/** Called once when the app's code starts, also when Android starts it without a screen. */
export function registerBackground(): void {
  setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  })

  TaskManager.defineTask(TASK, async () => {
    try {
      // The user's own money comes first.
      if (!(await lookForLeaving())) await lookForSpike()
      await refreshWidgets()
      return BackgroundTask.BackgroundTaskResult.Success
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed
    }
  })

  registerWidgetTaskHandler(async ({ widgetAction, widgetInfo, renderWidget }) => {
    if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return
    const { height, width, widgetName } = widgetInfo
    if (widgetAction === 'WIDGET_ADDED') renderWidget(glanceWidget(widgetName, { glance: null, height, width }))
    const glance = await glanceNow(widgetName)
    // Without an answer the last one stays. It says how old it is.
    if (glance) renderWidget(glanceWidget(widgetName, { glance, height, width }))
  })
}
