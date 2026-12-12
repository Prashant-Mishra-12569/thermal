/** Design tokens. Every colour in the app comes from here. */
export const colors = {
  paper: '#FBFAF7',
  /** Opaque white. Use `surfaceFrosted` for sheets that float over the map. */
  surface: '#FFFFFF',
  surfaceFrosted: 'rgba(255, 255, 255, 0.88)',
  ink: '#15120F',
  ink2: '#6B645C',
  /** Decorative only: 2.7:1 on white, too light for text people need to read. */
  ink3: '#A39C93',
  hairline: '#ECE7E0',
  heat0: '#FFF1DC',
  heat1: '#FFD29A',
  heat2: '#FF9F5A',
  /** Brand accent. Put `ink` on it, not white (2.9:1). */
  heat3: '#FF6A3D',
  heat4: '#E8336B',
  heat5: '#9B2CF0',
  /** Verdict colours are for icons and fills. Set the words in `ink`. */
  safe: '#1F9D6B',
  caution: '#D98A00',
  risk: '#D93A3A',
  seekerGold: '#C9A227',
  focus: '#2F6BFF',
  /** Centre of the logo. */
  markCore: '#FFE3B8',
} as const

export type ColorToken = keyof typeof colors
type HexColorToken = Exclude<ColorToken, 'surfaceFrosted'>

/** A token colour at a given opacity, for tints and washes. */
export function withAlpha(color: HexColorToken, alpha: number): string {
  const value = parseInt(colors[color].slice(1), 16)
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`
}

/** Map heat, coolest to hottest. `stop` is the heat value from 0 to 1. */
export const heatRamp = [
  { stop: 0, color: colors.heat0 },
  { stop: 0.2, color: colors.heat1 },
  { stop: 0.45, color: colors.heat2 },
  { stop: 0.7, color: colors.heat3 },
  { stop: 0.9, color: colors.heat4 },
  { stop: 1, color: colors.heat5 },
] as const

/** The ramp colour a heat value has reached. The map blends between stops; small drawings do not need to. */
export function heatColor(h: number): string {
  return (heatRamp.filter(({ stop }) => stop <= h).at(-1) ?? heatRamp[0]).color
}

/** Streets must still show through the glow. `faded` is for hexagons next to a chosen one. */
export const heatOpacity = { min: 0.55, rest: 0.75, max: 0.85, faded: 0.3 } as const

/** 4-point grid. */
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 40, giant: 56 } as const

export const screenPadding = spacing.xl

export const radius = { chip: 999, button: 16, card: 20, sheet: 28 } as const

export const elevation = {
  sheet: { boxShadow: `0px -8px 32px ${withAlpha('ink', 0.1)}` },
  card: { boxShadow: `0px 2px 12px ${withAlpha('ink', 0.06)}` },
} as const

/** Smallest comfortable targets, in dp. */
export const touch = { min: 48, button: 56, chip: 36 } as const

/** Durations in ms. */
export const motion = {
  spring: { damping: 18, stiffness: 180, mass: 1 },
  sheetSnapPoints: ['18%', '50%', '92%'],
  mapIntro: { duration: 1600, from: { zoom: 3, pitch: 0 }, to: { zoom: 12, pitch: 45 } },
  /** Hexagons rise in three waves, the nearest first. */
  hexGrow: { duration: 600, waves: 3, stagger: 120 },
  hexFade: 300,
  /** Back to the own area. */
  mapHome: 900,
  /** `step` is the time between two small changes: a calm pulse does not need every frame. */
  breathing: { duration: 2400, amount: 0.08, count: 3, step: 100 },
  numberChange: 400,
  holdToBuy: { normal: 800, risky: 2000, tickEvery: 0.25 },
  success: 900,
  shimmer: 1200,
  splashMax: 1200,
} as const
