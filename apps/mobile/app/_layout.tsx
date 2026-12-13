import { Geist_400Regular, Geist_500Medium, Geist_600SemiBold } from '@expo-google-fonts/geist'
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono'
import { InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useFonts } from 'expo-font'
import { router, Stack, type ErrorBoundaryProps, type Href } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import * as Notifications from 'expo-notifications'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { StyleSheet } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { CrashScreen } from '@/src/components'
import { refreshWidgets } from '@/src/glance/background'
import { watchConnection } from '@/src/offline/watch-connection'
import { useSaved } from '@/src/saved/store'
import { useAppReady } from '@/src/state/use-app-ready'
import { colors } from '@/src/theme/tokens'

void SplashScreen.preventAutoHideAsync()

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })
// A price is for right now: without a network it should fail and say so, not wait.
queryClient.setQueryDefaults(['order'], { networkMode: 'always' })
watchConnection()

export default function RootLayout() {
  const [fontsLoaded, fontsFailed] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    GeistMono_500Medium,
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
  })
  const restored = useAppReady()
  const ready = restored && (fontsLoaded || fontsFailed !== null)

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync()
  }, [ready])

  const tapped = Notifications.useLastNotificationResponse()
  const url = tapped?.notification.request.content.data?.url
  useEffect(() => {
    // Only our own token pages, whatever the alert says.
    if (ready && typeof url === 'string' && /^\/token\/[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(url)) router.push(url as Href)
  }, [ready, url, tapped])

  useEffect(() => {
    if (ready) void refreshWidgets().catch(() => undefined)
  }, [ready])

  if (!ready) return null
  return (
    <GestureHandlerRootView style={styles.root}>
      <QueryClientProvider client={queryClient}>
        <Stack screenOptions={{ contentStyle: styles.root, headerShown: false }} />
        <StatusBar style="dark" />
      </QueryClientProvider>
    </GestureHandlerRootView>
  )
}

/** Catches whatever breaks on any screen. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <CrashScreen
      onRetry={() => {
        // Whatever broke the screen may be in the data or on the screen itself, so start over without both.
        useSaved.getState().forget()
        queryClient.clear()
        try {
          router.replace('/')
        } catch {
          // No navigation to go back to yet. A retry starts at the beginning anyway.
        }
        void retry()
      }}
    />
  )
}

const styles = StyleSheet.create({ root: { backgroundColor: colors.paper, flex: 1 } })
