import { useEffect, useState } from 'react'
import { motion } from '@/src/theme/tokens'

const { duration, amount, step } = motion.breathing

/** A slow change in opacity, up and down by a few percent. Null while it rests. */
export function useBreath(active: boolean): number | null {
  const [offset, setOffset] = useState<number | null>(null)
  useEffect(() => {
    if (!active) return
    let elapsed = 0
    let timer: ReturnType<typeof setInterval> | undefined
    // Lets a fade that is still running finish first.
    const start = setTimeout(() => {
      timer = setInterval(() => {
        elapsed = (elapsed + step) % duration
        setOffset(amount * Math.sin((2 * Math.PI * elapsed) / duration))
      }, step)
    }, motion.hexFade)
    return () => {
      clearTimeout(start)
      clearInterval(timer)
      setOffset(null)
    }
  }, [active])
  return active ? offset : null
}
