import { calculateTenGod } from '../dayRelationships'
import { hasPair, STEM_COMBINATIONS } from './relationCatalog'
import { recordId } from './types'
import type { Scope, StemParticipant, StemRelationFact, StemRuntime } from './types'

export const scopes = ['natal', 'greatLuck', 'yearlyLuck', 'monthlyLuck', 'dailyLuck'] as const
const combines = (a: StemParticipant, b: StemParticipant) => hasPair(STEM_COMBINATIONS, a.stem, b.stem)

export function directScopes(scope: Scope): readonly Scope[] {
  const index = scopes.indexOf(scope)
  return index < 2 ? scopes.slice(0, index + 1) : ['natal', scopes[index - 1], scope]
}

export function stemRelations(id: string, stems: readonly StemParticipant[]): StemRelationFact[] {
  return stems.flatMap((source, i) => stems.flatMap((target, j) => {
    if (i === j) return []
    const relative = calculateTenGod(source.stem, target.stem)
    const actions: StemRelationFact['action'][] = []
    if (relative === '食神' || relative === '傷官') actions.push('generate')
    if (relative === '偏財' || relative === '正財') actions.push('control')
    if (i < j && combines(source, target)) actions.push('combine')
    return actions.map((action) => {
      const [from, to] = action === 'combine' && target.tenGod === '傷官' && source.tenGod === '偏官'
        ? [target, source] : [source, target]
      return { id: recordId('p0-stem-relation', [id, action, from.id, to.id]), action, source: from, target: to }
    })
  }))
}

/** 07 사주풀이예시 L476. Active intervening control limits natal reach. */
export function stemReachBlockers(fact: StemRelationFact, facts: readonly StemRelationFact[],
  runtime: ReadonlyMap<string, StemRuntime>): string[] {
  if (fact.action === 'combine' || fact.source.scope !== 'natal' || fact.target.scope !== 'natal') return []
  const order = ['year', 'month', 'day', 'time']
  const from = order.indexOf(fact.source.position)
  const to = order.indexOf(fact.target.position)
  return facts.filter(edge => {
    const middle = order.indexOf(edge.source.position)
    return edge.action === 'control' && edge.target.id === fact.source.id
      && edge.source.scope === 'natal' && runtime.get(edge.source.id) === 'active'
      && middle > Math.min(from, to) && middle < Math.max(from, to)
      && (Math.abs(middle - from) === 1 || !stemReachBlockers(edge, facts, runtime).length)
  }).map(edge => edge.id)
}

export function resolveStemRuntime(scope: Scope, stems: readonly StemParticipant[], inherited: ReadonlyMap<string, StemRuntime>,
  excludedPairs: readonly (readonly [string, string])[] = []) {
  const runtime = new Map(inherited)
  for (const stem of stems) if (!runtime.has(stem.id)) runtime.set(stem.id, 'active')
  const combinations: { participants: readonly string[]; effect: 'weakened' | 'stopped'; ruleId: string }[] = []
  const eligible = (left: StemParticipant, right: StemParticipant) => combines(left, right)
    && !excludedPairs.some(pair => pair.includes(left.id) && pair.includes(right.id))
  function apply(participants: readonly string[], effect: 'weakened' | 'stopped', ruleId: string) {
    participants.forEach((id) => runtime.set(id, effect))
    combinations.push({ participants, effect, ruleId })
  }
  if (scope === 'natal') {
    if (stems.length === 4) {
      const eligible = stemRelations('natal', stems).filter(fact => fact.action === 'combine'
        && [fact.source, fact.target].some(stem => stem.position === 'month')
        && [fact.source, fact.target].some(stem => stem.position === 'year' || stem.position === 'time'))
      // Year–month is nearer than month–hour. A stopped participant cannot pair again.
      eligible.sort((a, b) => Number(![a.source, a.target].some(stem => stem.position === 'year'))
        - Number(![b.source, b.target].some(stem => stem.position === 'year')))
      for (const { source, target } of eligible) {
        if (runtime.get(source.id) === 'active' && runtime.get(target.id) === 'active') apply([source.id, target.id], 'stopped', 'EX-051/natal')
      }
    }
    return { runtime, combinations }
  }

  const luck = stems.filter((stem) => stem.scope !== 'natal').sort((a, b) => scopes.indexOf(a.scope) - scopes.indexOf(b.scope))
  const paired = new Set<string>()
  for (const [i, stem] of luck.entries()) {
    if (paired.has(stem.id) || runtime.get(stem.id) === 'stopped') continue
    const partner = luck.slice(i + 1).find((other) =>
      !paired.has(other.id) && runtime.get(other.id) !== 'stopped' && eligible(stem, other))
    if (!partner) continue
    apply([stem.id, partner.id], 'weakened', 'EX-053')
    paired.add(stem.id)
    paired.add(partner.id)
  }
  // Only the incoming luck stem gets a new natal pass (LK-072 / IR-01).
  const natalOrder = { year: 0, month: 1, time: 2, day: 3, luck: 4 }
  const natalTargets = stems.filter(stem => stem.scope === 'natal' && !stem.dayMaster)
    .sort((a, b) => natalOrder[a.position] - natalOrder[b.position])
  for (const stem of luck.filter((item) => item.scope === scope && !paired.has(item.id) && runtime.get(item.id) === 'active')) {
    const partner = natalTargets.find(other => runtime.get(other.id) !== 'stopped' && eligible(stem, other))
    if (partner) apply([stem.id, partner.id], 'stopped', 'EX-052')
  }
  return { runtime, combinations }
}

