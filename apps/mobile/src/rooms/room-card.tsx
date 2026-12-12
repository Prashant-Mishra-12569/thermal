import { StyleSheet, Text, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'
import type { Room } from '@/src/api/schemas'
import { Mark } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { colors, elevation, radius, spacing } from '@/src/theme/tokens'
import { fonts, typography } from '@/src/theme/typography'
import { showRoomCode } from './code'

const QR = 232
const LOGO = 48

/** What a host holds up: scan it, or type the code under it. */
export function RoomCard({ room }: { room: Pick<Room, 'code' | 'joinUrl'> }) {
  return (
    <View style={styles.card}>
      <View accessibilityLabel={copy.rooms.qr(room.code)} accessibilityRole="image" accessible style={styles.qr}>
        {/* The highest error correction, so the mark in the middle takes nothing away. */}
        <QRCode backgroundColor={colors.surface} color={colors.ink} ecl="H" size={QR} value={room.joinUrl} />
        <View style={styles.logo}>
          <Mark size={LOGO - 8} />
        </View>
      </View>
      <Text selectable style={styles.code}>
        {showRoomCode(room.code)}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    ...elevation.card,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.sheet,
    gap: spacing.lg,
    paddingBottom: spacing.xl,
    paddingTop: spacing.xxl,
  },
  qr: { alignItems: 'center', height: QR, justifyContent: 'center', width: QR },
  logo: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: LOGO / 2,
    height: LOGO,
    justifyContent: 'center',
    position: 'absolute',
    width: LOGO,
  },
  code: { ...typography.display, color: colors.ink, fontFamily: fonts.mono, letterSpacing: 4 },
})
