import { describe, expect, it } from 'vitest'
import { COPY } from '../../../../packages/shared/src/copy'
import { copy } from './strings'

describe('copy', () => {
  it('uses the same words as the shared package', () => {
    expect(copy.heat.trend).toEqual(COPY.trend)
    expect(copy.safety.verdict).toEqual(COPY.verdict)
    expect(copy.safety.footer).toBe(COPY.safety.footer)
    expect(copy.buy.hold('$10')).toBe(COPY.buy.hold('$10'))
    expect(copy.buy.holdAnyway(copy.buy.redFlags)).toBe(COPY.buy.redWarning)
    expect(copy.buy.anyway('$10')).toContain(COPY.buy.anyway)
    expect(copy.safety.someUnavailable).toBe(COPY.safety.someUnavailable)
  })

  it('fills in the examples from the plan', () => {
    expect(copy.heat.subtitle('5 km', '24 h', 14)).toBe('5 km · last 24 h · 14 people')
    expect(`${copy.heat.buyers(11)} · ${copy.heat.holding(8)}`).toBe('11 buyers · 8 still holding')
    expect(copy.states.offline('4 min ago')).toBe("You're offline. Showing what we saw 4 min ago.")
    expect(copy.states.marketSlow('2 min ago')).toBe(
      'Market data is a bit slow. Showing the last update from 2 min ago.',
    )
    expect(copy.buy.success('1,234', 'JUP')).toBe('Done. You received 1,234 JUP.')
    expect(copy.buy.lowSol('0.004')).toBe('You need about 0.004 SOL more for this buy.')
    expect(copy.alerts.body(6, 'BONK')).toBe('6 people bought BONK in the last hour. Tap to see its safety check.')
    const { lead, name, rest } = copy.rooms.joined('IBW Hall B')
    expect(lead + name + rest).toBe("You're in IBW Hall B. Here's what the room is buying.")
  })
})
