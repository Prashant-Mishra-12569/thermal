import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'
import Svg, { Line, Polygon } from 'react-native-svg'
import type { Room } from '@/src/api/schemas'
import { Mark } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { HEX_RATIO, hexPoints } from '@/src/theme/hex-shape'
import { colors, elevation, heatColor, radius, spacing, withAlpha } from '@/src/theme/tokens'
import { fonts, typography } from '@/src/theme/typography'
import { showRoomCode } from './code'

const NOTCH = 22
const QR = 208
const LOGO = 46

export interface TicketProps {
  /** The room name, or a field to type it in. */
  title: ReactNode
  lines: readonly string[]
  /** How many seats glow in the corner, up to seven. */
  lit: number
  /** Below the tear line. */
  children: ReactNode
}

/** A room as a ticket: what it is at the top, the way in below the tear line. */
export function Ticket({ title, lines, lit, children }: TicketProps) {
  return (
    <View style={styles.ticket}>
      <View style={styles.top}>
        <Seats lit={lit} />
        <View style={styles.title}>
          {typeof title === 'string' ? (
            <Text accessibilityRole="header" style={styles.name}>
              {title}
            </Text>
          ) : (
            title
          )}
        </View>
        <View>
          {lines.map((line) => (
            <Text key={line} style={styles.line}>
              {line}
            </Text>
          ))}
        </View>
      </View>
      <View aria-hidden style={styles.tear}>
        <Svg height={2} style={styles.dashes} width="100%">
          <Line
            stroke={colors.ink3}
            strokeDasharray="2 7"
            strokeLinecap="round"
            strokeWidth={2}
            x1="0"
            x2="100%"
            y1="1"
            y2="1"
          />
        </Svg>
        <View style={[styles.notch, styles.left]} />
        <View style={[styles.notch, styles.right]} />
      </View>
      <View style={styles.bottom}>{children}</View>
    </View>
  )
}

/** What a host holds up: scan it, or type the code under it. */
export function RoomPass({ room }: { room: Pick<Room, 'code' | 'joinUrl'> }) {
  return (
    <View style={styles.pass}>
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

const R = 15
const SEATS = [
  [0, 0],
  [1, 0],
  [0.5, -1],
  [-0.5, -1],
  [-1, 0],
  [-0.5, 1],
  [0.5, 1],
].map(([x, y]) => [x! * (R * 2 + 4) * HEX_RATIO, y! * (R * 1.5 + 3)] as const)

function Seats({ lit }: { lit: number }) {
  return (
    <Svg aria-hidden height={96} style={styles.seats} viewBox="-50 -48 100 96" width={100}>
      {SEATS.map(([x, y], i) => (
        <Polygon
          fill={i < lit ? heatColor(0.95 - i * 0.12) : 'none'}
          key={i}
          points={hexPoints(x, y, R - 1.5)}
          stroke={i < lit ? heatColor(0.95 - i * 0.12) : withAlpha('ink3', 0.5)}
          strokeLinejoin="round"
          strokeWidth={i < lit ? 3 : 1.2}
        />
      ))}
    </Svg>
  )
}

const styles = StyleSheet.create({
  ticket: { ...elevation.card, borderRadius: radius.sheet },
  top: {
    backgroundColor: colors.ink,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    gap: spacing.xl,
    overflow: 'hidden',
    padding: spacing.xxl,
    paddingBottom: spacing.xl,
  },
  // Beside the name, partly off the edge.
  seats: { position: 'absolute', right: -14, top: -10 },
  title: { marginRight: 70 },
  name: { ...typography.display, color: colors.paper, fontSize: 36, lineHeight: 40 },
  line: { ...typography.body, color: withAlpha('paper', 0.72) },
  tear: { backgroundColor: colors.surface, height: NOTCH, justifyContent: 'center', paddingHorizontal: NOTCH },
  dashes: { alignSelf: 'center' },
  notch: {
    backgroundColor: colors.paper,
    borderRadius: NOTCH / 2,
    height: NOTCH,
    position: 'absolute',
    width: NOTCH,
  },
  left: { left: -NOTCH / 2 },
  right: { right: -NOTCH / 2 },
  bottom: {
    backgroundColor: colors.surface,
    borderBottomLeftRadius: radius.sheet,
    borderBottomRightRadius: radius.sheet,
    padding: spacing.xxl,
    paddingTop: spacing.md,
  },
  pass: { alignItems: 'center', gap: spacing.lg },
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
  code: { color: colors.ink, fontFamily: fonts.mono, fontSize: 30, letterSpacing: 4, lineHeight: 38 },
})
