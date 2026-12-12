import * as Haptics from 'expo-haptics'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle } from 'react-native-svg'
import { copy } from '@/src/copy/strings'
import { colors, motion, radius, spacing, touch } from '@/src/theme/tokens'
import { typography } from '@/src/theme/typography'
import { Button } from './button'
import { ToneIcon } from './tone-icon'
import { useScreenReader } from './use-screen-reader'

const STEPS = Math.round(1 / motion.holdToBuy.tickEvery)
const RING = { size: 28, stroke: 3.5 }
const RADIUS = (RING.size - RING.stroke) / 2
const LENGTH = 2 * Math.PI * RADIUS
const AnimatedCircle = Animated.createAnimatedComponent(Circle)

export interface HoldButtonProps {
  label: string
  /** Why to think twice. Also makes the hold longer. */
  warning?: string | null
  /** What a screen reader user confirms, because holding does not work with one. */
  confirm: { question: string; yes: string }
  /** True from the first touch until it is released, finished or dismissed. Keep the price still meanwhile. */
  onHoldChange: (holding: boolean) => void
  onComplete: () => void
}

/**
 * Hold to confirm. Letting go early cancels. With a screen reader on it is a normal button that asks first.
 * Give it a new `key` when the label or warning changes, so a hold never carries over to something else.
 */
export function HoldButton(props: HoldButtonProps) {
  const screenReader = useScreenReader()
  const { warning } = props
  return (
    <View style={styles.box}>
      {warning ? (
        <View accessible style={styles.warning}>
          <ToneIcon tone="risk" />
          <Text style={styles.warningText}>{screenReader ? warning : copy.buy.holdAnyway(warning)}</Text>
        </View>
      ) : null}
      {screenReader ? <ConfirmButton {...props} /> : <Hold {...props} />}
    </View>
  )
}

function Hold({ label, warning, onHoldChange, onComplete }: HoldButtonProps) {
  const still = useReducedMotion()
  const progress = useSharedValue(0)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const duration = warning ? motion.holdToBuy.risky : motion.holdToBuy.normal

  // A hold never outlives its button.
  const abandon = useEffectEvent(() => {
    if (!timers.current.length) return
    timers.current.forEach(clearTimeout)
    timers.current = []
    onHoldChange(false)
  })
  useEffect(() => () => abandon(), [])

  function start() {
    if (timers.current.length) return
    onHoldChange(true)
    if (!still) progress.set(withTiming(1, { duration, easing: Easing.linear }))
    for (let step = 1; step < STEPS; step++) {
      timers.current.push(
        setTimeout(
          () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined)
            // Less motion: the ring fills in four steps.
            if (still) progress.set(step / STEPS)
          },
          (duration * step) / STEPS,
        ),
      )
    }
    timers.current.push(
      setTimeout(() => {
        stop()
        onComplete()
      }, duration),
    )
  }

  function stop() {
    if (!timers.current.length) return
    timers.current.forEach(clearTimeout)
    timers.current = []
    progress.set(still ? 0 : withTiming(0, { duration: 150 }))
    onHoldChange(false)
  }

  const ring = useAnimatedProps(() => ({ strokeDashoffset: LENGTH * (1 - progress.get()) }))

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPressIn={start}
      onPressOut={stop}
      style={[styles.button, warning ? styles.risky : null]}
    >
      <Svg aria-hidden height={RING.size} width={RING.size}>
        <Circle
          cx={RING.size / 2}
          cy={RING.size / 2}
          fill="none"
          opacity={0.35}
          r={RADIUS}
          stroke={colors.surface}
          strokeWidth={RING.stroke}
        />
        <AnimatedCircle
          animatedProps={ring}
          cx={RING.size / 2}
          cy={RING.size / 2}
          fill="none"
          r={RADIUS}
          stroke={colors.surface}
          strokeDasharray={LENGTH}
          strokeLinecap="round"
          strokeWidth={RING.stroke}
          transform={`rotate(-90 ${RING.size / 2} ${RING.size / 2})`}
        />
      </Svg>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  )
}

function ConfirmButton({ label, warning, confirm, onHoldChange, onComplete }: HoldButtonProps) {
  const [asking, setAsking] = useState(false)
  const abandon = useEffectEvent(() => {
    if (asking) onHoldChange(false)
  })
  useEffect(() => () => abandon(), [])
  function ask(next: boolean) {
    setAsking(next)
    onHoldChange(next)
  }
  const variant = warning ? 'danger' : 'primary'
  if (!asking) {
    return <Button accessibilityHint={copy.buy.confirmHint} label={label} onPress={() => ask(true)} variant={variant} />
  }
  return (
    <View style={styles.box}>
      <Text accessibilityLiveRegion="assertive" style={styles.question}>
        {confirm.question}
      </Text>
      <Button
        label={confirm.yes}
        onPress={() => {
          ask(false)
          onComplete()
        }}
        variant={variant}
      />
      <Button label={copy.buy.confirmNo} onPress={() => ask(false)} variant="secondary" />
    </View>
  )
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm },
  warning: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  warningText: { ...typography.body, color: colors.ink, flexShrink: 1 },
  button: {
    alignItems: 'center',
    backgroundColor: colors.ink,
    borderRadius: radius.button,
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'center',
    minHeight: touch.button,
    minWidth: touch.min,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  risky: { backgroundColor: colors.risk },
  label: { ...typography.headline, color: colors.surface, flexShrink: 1, textAlign: 'center' },
  question: { ...typography.headline, color: colors.ink, textAlign: 'center' },
})
