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
import { loadGlance, type Glance } from './glance'
import { findSpike, mayTell, recent } from './spike'
import { GlanceWidget, WIDGET_NAME } from './widget'

const TASK = 'thermal.look-around'
const CHANNEL = 'heat'
/** Minutes. The shortest Android allows; it may wait longer to save battery. */
const EVERY = 15

/** Without a screen the saved settings may not be back from storage yet. */
async function settings() {
  if (!useApp.persist.hasHydrated()) await useApp.persist.rehydrate()
  return useApp.getState()
}

async function glanceNow(): Promise<Glance | null> {
  const { area } = await settings()
  return loadGlance(api, area?.cell, Date.now()).catch(() => null)
}

export async function refreshWidget(): Promise<void> {
  if ((await getWidgetInfo(WIDGET_NAME)).length === 0) return
  const glance = await glanceNow()
  // Nothing new: what is on the home screen says how old it is.
  if (!glance) return
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: ({ height }) => <GlanceWidget glance={glance} height={height} />,
  })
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
      await lookForSpike()
      await refreshWidget()
      return BackgroundTask.BackgroundTaskResult.Success
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed
    }
  })

  registerWidgetTaskHandler(async ({ widgetAction, widgetInfo, renderWidget }) => {
    if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return
    const { height } = widgetInfo
    if (widgetAction === 'WIDGET_ADDED') renderWidget(<GlanceWidget glance={null} height={height} />)
    const glance = await glanceNow()
    // Without an answer the last one stays. It says how old it is.
    if (glance) renderWidget(<GlanceWidget glance={glance} height={height} />)
  })
}
