import { useEffect, useState } from 'react'
import type { HeatCell } from '@/src/api/schemas'
import { motion } from '@/src/theme/tokens'
import { growGroups, type GrowGroup } from './hexes'

/** Time for the map to draw the flat hexagons before they rise. */
const GROUND_MS = 100
const RISE_MS = motion.hexGrow.duration + (motion.hexGrow.waves - 1) * motion.hexGrow.stagger + 100

export interface Growth {
  cells: readonly HeatCell[]
  groups: GrowGroup[]
  rising: boolean
}

/**
 * Plays the hexagons rising from the ground once, for the first heat that arrives. A refresh during that second
 * waits for the end, and later ones never play it again. Null before and after.
 */
export function useGrowth(
  cells: readonly HeatCell[],
  { ready, still, from }: { ready: boolean; still: boolean; from: [number, number] | null },
) {
  const [growth, setGrowth] = useState<Growth | null>(null)
  const [grown, setGrown] = useState(false)

  useEffect(() => {
    if (!ready || still || grown || growth || !cells.length) return
    const timer = setTimeout(() => setGrowth({ cells, groups: growGroups(cells, from), rising: false }), 0)
    return () => clearTimeout(timer)
  }, [cells, from, grown, growth, ready, still])

  useEffect(() => {
    if (!growth) return
    const timer = setTimeout(
      () => {
        if (growth.rising) {
          setGrown(true)
          setGrowth(null)
        } else setGrowth({ ...growth, rising: true })
      },
      growth.rising ? RISE_MS : GROUND_MS,
    )
    return () => clearTimeout(timer)
  }, [growth])

  return { growth, grown: grown || still }
}
