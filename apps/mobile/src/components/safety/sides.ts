import type { SafetyCheck, TokenBundle } from '@/src/api/schemas'
import { copy } from '@/src/copy/strings'

export type SideLevel = 'ok' | 'warn' | 'risk' | 'none'

/** The six questions behind the checks, clockwise from the top right, one for each side of the hexagon. */
export const SIDES = [
  { key: 'selling', checks: ['honeypot'] },
  { key: 'rules', checks: ['mint_authority', 'freeze_authority'] },
  { key: 'owners', checks: ['top_holders', 'creator_share'] },
  { key: 'trading', checks: ['price_move', 'unusual_trading', 'gt_score'] },
  { key: 'age', checks: ['pool_age'] },
  { key: 'money', checks: ['liquidity', 'liquidity_pull'] },
] as const

export type SideKey = (typeof SIDES)[number]['key']

const RANK = { ok: 0, info: 0, warn: 1, risk: 2 } as const

/** The worst answer on each side. 'none' when nothing could be checked there. */
export function sideLevels(checks: readonly SafetyCheck[]): SideLevel[] {
  return SIDES.map((side) => {
    const found = checks.filter((c) => (side.checks as readonly string[]).includes(c.id))
    if (!found.length) return 'none'
    const worst = Math.max(...found.map((c) => RANK[c.level]))
    return worst === 2 ? 'risk' : worst === 1 ? 'warn' : 'ok'
  })
}

/** Which side a check belongs to, or -1 for one this version does not know. */
export const sideOf = (id: string) => SIDES.findIndex((side) => (side.checks as readonly string[]).includes(id))

/** Problems first, the serious ones on top. */
export function sortChecks(checks: readonly SafetyCheck[]) {
  return {
    problems: checks.filter((c) => c.level === 'risk').concat(checks.filter((c) => c.level === 'warn')),
    fine: checks.filter((c) => c.level === 'ok' || c.level === 'info'),
  }
}

/** One line under the verdict that says how much there is to read. */
export function summary(verdict: TokenBundle['safety']['verdict'], checks: readonly SafetyCheck[], label: string) {
  const { summary: words } = copy.safety
  const risks = checks.filter((c) => c.level === 'risk').length
  const warns = checks.filter((c) => c.level === 'warn').length
  if (!checks.length) return copy.safety.noChecks
  if (risks) return words.risks(risks, label)
  if (warns) return words.warns(warns, label)
  return verdict === 'healthy' ? words.clear : words.incomplete
}
