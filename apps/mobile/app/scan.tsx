import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { useIsFocused, useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { Button, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { BackButton } from '@/src/nav/back-button'
import { readRoomCode } from '@/src/rooms/code'
import { colors, radius } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'

/** Reads the QR code of a room. Pictures never leave the camera preview. */
export default function Scan() {
  const router = useRouter()
  const focused = useIsFocused()
  const [permission, ask] = useCameraPermissions()
  const [wrong, setWrong] = useState(false)
  const found = useRef(false)

  // The camera keeps reporting the same code many times a second.
  const onCode = (text: string) => {
    if (found.current) return
    const code = readRoomCode(text)
    if (!code) return setWrong(true)
    found.current = true
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined)
    router.replace({ pathname: '/r/[code]', params: { code } })
  }

  const blocked = permission !== null && !permission.granted && !permission.canAskAgain
  return (
    <Screen
      actions={
        permission && !permission.granted ? (
          <Button
            label={blocked ? copy.rooms.cameraSettings : copy.rooms.allowCamera}
            onPress={() => void (blocked ? Linking.openSettings() : ask())}
          />
        ) : undefined
      }
    >
      <BackButton />
      <Text accessibilityRole="header" style={styles.title}>
        {copy.rooms.scan}
      </Text>
      <Text accessibilityLiveRegion="polite" style={styles.lead}>
        {!permission?.granted ? copy.rooms.camera : wrong ? copy.rooms.notOurs : copy.rooms.point}
      </Text>
      {permission?.granted ? (
        <View style={styles.frame}>
          {focused ? (
            <CameraView
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              facing="back"
              onBarcodeScanned={({ data }) => onCode(data)}
              style={styles.camera}
            />
          ) : null}
        </View>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.ink },
  lead: { ...typography.lead, color: colors.ink2 },
  frame: { aspectRatio: 3 / 4, backgroundColor: colors.ink, borderRadius: radius.sheet, overflow: 'hidden' },
  camera: { flex: 1 },
})
