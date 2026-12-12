import { describe, expect, it } from 'vitest'
import { colors, heatRamp, withAlpha } from './tokens'

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((value) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** The colour you see when `top` is drawn over `bottom` at `alpha`. */
function over(top: string, bottom: string, alpha: number) {
  const under = rgb(bottom)
  const mixed = rgb(top).map((c, i) => Math.round(c * alpha + under[i]! * (1 - alpha)))
  return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

describe('text contrast', () => {
  it.each([
    ['ink on paper', colors.ink, colors.paper],
    ['ink on surface', colors.ink, colors.surface],
    ['ink2 on paper', colors.ink2, colors.paper],
    ['ink2 on surface', colors.ink2, colors.surface],
    ['primary button', colors.paper, colors.ink],
    ['danger button', colors.surface, colors.risk],
    ['ink on the brand accent', colors.ink, colors.heat3],
    ['ink on a safe tint', colors.ink, over(colors.safe, colors.surface, 0.14)],
    ['ink on a caution tint', colors.ink, over(colors.caution, colors.surface, 0.14)],
    ['ink on a risk tint', colors.ink, over(colors.risk, colors.surface, 0.14)],
    ['ink2 on a frosted sheet over the hottest glow', colors.ink2, over(colors.surface, colors.heat5, 0.88)],
  ])('%s is at least 4.5:1', (_name, text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5)
  })

  // Known gaps in the palette. If one of these starts passing, it can be used for text.
  it.each([
    ['ink3 on surface', colors.ink3, colors.surface],
    ['ink3 on paper', colors.ink3, colors.paper],
    ['safe on surface', colors.safe, colors.surface],
    ['caution on surface', colors.caution, colors.surface],
    ['risk on paper', colors.risk, colors.paper],
    ['white on the brand accent', colors.surface, colors.heat3],
    ['seekerGold on surface', colors.seekerGold, colors.surface],
  ])('%s is too light for text', (_name, text, background) => {
    expect(contrast(text, background)).toBeLessThan(4.5)
  })
})

describe('tokens', () => {
  it('builds a tint from a token', () => {
    expect(withAlpha('ink', 0.1)).toBe('rgba(21, 18, 15, 0.1)')
  })

  it('has the planned heat stops', () => {
    expect(heatRamp.map((step) => step.stop)).toEqual([0, 0.2, 0.45, 0.7, 0.9, 1])
  })
})
