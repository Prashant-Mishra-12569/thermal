import { describe, expect, it } from 'vitest'
import type { HeatCell } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'
import { ridge } from '@/src/sheets/heat-ridge'
import { byHeat, warmth } from './area'

const cell = (id: string, h: number, buyers: number | null = 3): HeatCell => ({ id, h, people: 5, buyers })
const { warmth: words } = copy.area

describe('warmth', () => {
  it.each([
    ['alone', cell('a', 0.4), [], words.only],
    ['without visible buying', cell('a', 0, null), [cell('b', 0.4)], words.quiet],
    ['first', cell('a', 0.9), [cell('b', 0.4), cell('c', 0)], words.warmest],
    ['sharing first place', cell('a', 0.9), [cell('b', 0.9), cell('c', 0)], words.tied],
    ['in the middle', cell('a', 0.5), [cell('b', 0.9), cell('c', 0.5), cell('d', 0.1)], words.middle(1, 3)],
    ['last', cell('a', 0.1), [cell('b', 0.9), cell('c', 0.5)], words.coolest],
  ])('%s', (_name, own, others, expected) => {
    expect(warmth(own, [...others, own])).toBe(expected)
  })
})

it('always ranks equal areas the same way', () => {
  const cells = [cell('c', 0.5), cell('a', 0.5), cell('b', 0.5, 9), cell('d', 0.7)]
  expect(byHeat(cells).map((c) => c.id)).toEqual(['d', 'b', 'a', 'c'])
  expect(byHeat([...cells].reverse())).toEqual(byHeat(cells))
})

it('draws at most eight pillars, always with the chosen one, from cool to hot', () => {
  const cells = Array.from({ length: 40 }, (_, i) => cell(String(i).padStart(2, '0'), i / 40))
  for (const own of cells) {
    const shown = ridge(own, cells)
    expect(shown).toHaveLength(8)
    expect(shown).toContain(own)
    expect(new Set(shown).size).toBe(8)
    expect(shown.map((c) => c.h)).toEqual(shown.map((c) => c.h).sort((a, b) => a - b))
  }
  expect(ridge(cells[0]!, cells.slice(0, 3))).toHaveLength(3)
})
