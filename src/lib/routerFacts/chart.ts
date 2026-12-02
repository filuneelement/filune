import { calculateCanonicalChart } from '../canonical/calculateCanonicalChart'
import type { BirthInput } from '../canonical/types'
import { CURRENT_CALCULATION_VERSION } from '../canonical/version'
import { calculateEightCharWithoutBirthTime } from '../calculateEightChar'
import { calculateTenGod } from '../dayRelationships'
import { HIDDEN_STEM_ROLE_TABLE } from '../hiddenStemRoleTable'
import { findRisshunBoundary } from '../solarTermPillars'
import { calculateTwelveStage, type EarthlyBranch, type HeavenlyStem } from '../twelveStages'
import { resolveRouterBranchFacts, roots, type BranchParticipant } from './branches'
import { directScopes, resolveStemRuntime, stemReachBlockers, stemRelations } from './stems'
import { evaluateStemFunctionEffects, evaluateStemEffectiveness } from './stemEffects'
import type { Scope, StemParticipant, StemRelationFact, StemRuntime } from './types'

type Period = { id: string; scope: Scope; pillar: string; from: string; to: string }
type Placement = 'year' | 'month' | 'day' | 'time' | 'luck'
const localDate = (at: Date, zone: string) => {
  const fields = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(at)
  const get = (key: string) => Number(fields.find(field => field.type === key)?.value)
  return { year: get('year'), month: get('month'), day: get('day') }
}
function dayBoundary(day: ReturnType<typeof localDate>, zone: string) {
  const target = Date.UTC(day.year, day.month - 1, day.day)
  let low = target - 36 * 3600_000, high = target + 36 * 3600_000
  while (high - low > 1) {
    const mid = Math.floor((high + low) / 2)
    const date = localDate(new Date(mid), zone)
    if (Date.UTC(date.year, date.month - 1, date.day) < target) low = mid
    else high = mid
  }
  return new Date(high).toISOString()
}

export function buildRouterChart(birth: BirthInput, referenceTime: string) {
  const at = new Date(referenceTime)
  const jstYear = new Date(at.getTime() + 9 * 3600_000).getUTCFullYear()
  const monthlyLuckYear = at < findRisshunBoundary(jstYear).instant ? jstYear - 1 : jstYear
  const canonical = calculateCanonicalChart(birth, { referenceTime, monthlyLuckYear, calculationVersion: CURRENT_CALCULATION_VERSION })
  const day = canonical.chart.pillars.day
  if (day.status !== 'confirmed') throw new TypeError('Confirmed birth day required')
  const dayStem = day.value.stem
  const zone = birth.birthplace?.timezone ?? 'Asia/Seoul'
  const local = localDate(at, zone)
  const tomorrow = new Date(Date.UTC(local.year, local.month - 1, local.day + 1))
  const daily: Period = { id: 'd' + local.year + '-' + local.month + '-' + local.day, scope: 'dailyLuck',
    pillar: calculateEightCharWithoutBirthTime(local).day,
    from: dayBoundary(local, zone),
    to: dayBoundary({ year: tomorrow.getUTCFullYear(), month: tomorrow.getUTCMonth() + 1, day: tomorrow.getUTCDate() }, zone) }

  const makePeriod = (scope: Scope, card?: { pillar: string; startInstant?: string; endInstant?: string }): Period | undefined =>
    card?.startInstant && card.endInstant
      ? { id: scope[0] + card.startInstant.slice(0, 10), scope, pillar: card.pillar, from: card.startInstant, to: card.endInstant }
      : undefined
  const greatCards = canonical.greatLuck.status === 'available' ? canonical.greatLuck.value.cards : []
  const great = greatCards.map(card => makePeriod('greatLuck', card)).filter(period => period !== undefined)
  const yearly = canonical.yearlyLuck.cards.map(card => makePeriod('yearlyLuck', card)!)
  const monthly = canonical.monthlyLuck.cards.map(card => makePeriod('monthlyLuck', card)!)
  const contains = (period: Period, instant: number) => Date.parse(period.from) <= instant && instant < Date.parse(period.to)
  const selectedGreat = great.findIndex(period => contains(period, at.getTime()))
  const currentYear = yearly.find(period => contains(period, at.getTime()))
  const currentMonth = monthly.find(period => contains(period, at.getTime()))
  const nextYear = yearly[canonical.yearlyLuck.currentIndex + 1]

  const natalStems: StemParticipant[] = []
  const natalBranches: BranchParticipant[] = []
  function add(id: string, pillar: string, scope: Scope, position: Placement, stems: StemParticipant[], branches: BranchParticipant[]) {
    const [stem, branch] = pillar
    stems.push({ id: id + ':s', stem, scope, position, tenGod: calculateTenGod(dayStem, stem), dayMaster: position === 'day' })
    branches.push({ id: id + ':b', branch: branch as EarthlyBranch, scope })
  }
  for (const position of ['year', 'month', 'day', 'time'] as const) {
    const pillar = canonical.chart.pillars[position]
    if (pillar.status === 'confirmed') add(position, pillar.value.ganZhi, 'natal', position, natalStems, natalBranches)
  }
  const natalIds = new Set(natalBranches.map(branch => branch.id))
  type BranchChange = ReturnType<typeof resolveRouterBranchFacts>['changes'][number]
  function buildChain(periods: readonly (Period | undefined)[], instant: number) {
    const stems = [...natalStems], branches = [...natalBranches]
    let priorBranch: (BranchChange & { origin?: Period })[] = []
    let priorCombinations: { participants: readonly string[]; effect: StemRuntime; origin?: Period }[] = []
    let priorStemPaths: (StemRelationFact & { origin: Period })[] = []
    return [undefined, ...periods.filter(period => period !== undefined)].map(period => {
      const scope = period?.scope ?? 'natal'
      const id = period?.id ?? 'natal'
      if (period) add(id, period.pillar, scope, 'luck', stems, branches)
      const direct = directScopes(scope)
      const scopedStems = stems.filter(stem => direct.includes(stem.scope))
      const scopedBranches = branches.filter(branch => direct.includes(branch.scope))
      const natalStemIds = new Set(natalStems.map(stem => stem.id))
      const kept = priorCombinations.filter(change => (!change.origin || contains(change.origin, instant))
        && change.participants.some(member => natalStemIds.has(member)))
      const inherited = new Map(kept.flatMap(change => change.participants.map(member => [member, change.effect])))
      const stemRuntime = resolveStemRuntime(scope, scopedStems, inherited)
      const combinations = stemRuntime.combinations.map(({ participants, effect }) => ({ participants, effect, origin: period }))
      const expired = [...priorBranch, ...priorCombinations].filter(change => change.origin && !contains(change.origin, instant))
        .map(change => ({ participants: change.participants, origin: change.origin }))
      priorCombinations = [...kept, ...combinations]
      const validBranches = priorBranch.filter(change => !change.origin || contains(change.origin, instant))
      const { changes, ...branch } = resolveRouterBranchFacts(id, scopedBranches, validBranches)
      const dated = (change: BranchChange) => ({ ...change, origin: validBranches.find(old =>
        old.kind === change.kind && old.participants.join() === change.participants.join())?.origin ?? period })
      priorBranch = [...changes.map(dated), ...validBranches.filter(change =>
        branch.carried.some(item => item.id === change.id) || branch.carriedContacts.some(item => item.id === change.id))]
      const strengths = [...branch.strength, ...validBranches.flatMap(change =>
        'elementStem' in change && branch.carried.some(item => item.id === change.id) ? [change] : [])]
      const support = roots(id, stems, branches, strengths)
      const facts = stemRelations(id, scopedStems)
      const directIds = new Set(scopedStems.map(stem => stem.id))
      const byBlockers = new Map(facts.map(fact => [fact.id, stemReachBlockers(fact, facts, stemRuntime.runtime)]))
      const applied = evaluateStemFunctionEffects(facts.filter(fact => !byBlockers.get(fact.id)?.length), stemRuntime.runtime, support.states)
      const carriedPaths = priorStemPaths.filter(path => contains(path.origin, instant)
        && (!directIds.has(path.source.id) || !directIds.has(path.target.id)))
      const carriedEffects = carriedPaths.flatMap(path => evaluateStemFunctionEffects([path], stemRuntime.runtime, support.states)
        .filter(effect => natalStemIds.has(effect.targetEntityId) && (effect.kind === 'strengthen' || effect.reducesFunction))
        .map(effect => ({ ...effect, origin: path.origin })))
      const expiredStemPaths = priorStemPaths.filter(path => !contains(path.origin, instant)).map(path => path.id)
      priorStemPaths = [...carriedPaths.filter(path => carriedEffects.some(effect => effect.relationFactId === path.id)),
        ...(period ? facts.filter(path => path.source.scope !== 'natal' || path.target.scope !== 'natal')
          .filter(path => applied.some(effect => effect.relationFactId === path.id && natalStemIds.has(effect.targetEntityId)
            && (effect.kind === 'strengthen' || effect.reducesFunction))).map(path => ({ ...path, origin: period })) : [])]
      const branchActions = scopedBranches.flatMap((source, i) => scopedBranches.flatMap((target, j) => {
        if (i === j) return []
        const first = HIDDEN_STEM_ROLE_TABLE[source.branch].find(item => item.role === 'main')!
        const second = HIDDEN_STEM_ROLE_TABLE[target.branch].find(item => item.role === 'main')!
        const relationship = calculateTenGod(first.stem, second.stem)
        const action = ['食神', '傷官'].includes(relationship) ? 'generate'
          : ['正財', '偏財'].includes(relationship) ? 'control' : undefined
        if (!action) return []
        const strengthRefs = strengths.filter(group => group.participants.includes(source.id)
          && ['比肩', '劫財'].includes(calculateTenGod(group.elementStem, first.stem)))
        const adjacent = source.scope !== 'natal' || target.scope !== 'natal' || Math.abs(i - j) === 1
        const reachable = adjacent || source.id === 'month:b' || strengthRefs.some(group => group.participants.includes(target.id))
        const bindingRefs = [...branch.bonding, ...validBranches.filter(bond => branch.carried.some(change => change.id === bond.id))]
          .filter(bond => 'independentFunction' in bond && bond.participants.includes(source.id))
        return [{ source: source.id, target: target.id, action, reachable,
          confirmed: reachable && (adjacent || strengthRefs.length > 0 || bindingRefs.length === 0),
          strengthRefs: strengthRefs.map(item => item.id), bindingRefs: bindingRefs.map(item => item.id) }]
      }))
      return { period, scope, direct, stems: scopedStems, branches: scopedBranches.map(branch => ({ ...branch,
        hidden: HIDDEN_STEM_ROLE_TABLE[branch.branch].map(hidden => ({ ...hidden, tenGod: calculateTenGod(dayStem, hidden.stem) })) })),
      branch: { ...branch, directedActions: branchActions }, roots: support,
      stages: stems.map(stem => ({ stem: stem.id, byBranch: Object.fromEntries(scopedBranches.map(branch =>
        [branch.id, calculateTwelveStage(stem.stem as HeavenlyStem, branch.branch)])) })),
      stem: { states: Object.fromEntries(stemRuntime.runtime), combinations, carriedCombinations: kept, carriedEffects, expiredStemPaths,
        effectiveness: evaluateStemEffectiveness(stemRuntime.runtime, [...applied, ...carriedEffects])
          .map(({ entityId, currentFunction }) => ({ entityId, currentFunction })),
        relations: facts.map(fact => ({ id: fact.id, action: fact.action, source: fact.source.id, target: fact.target.id,
          blockers: byBlockers.get(fact.id), applied: applied.filter(effect => effect.relationFactId === fact.id),
          stoppedParticipants: [fact.source, fact.target].filter(member => stemRuntime.runtime.get(member.id) === 'stopped').map(member => member.id) })) },
      expired,
      natalParticipants: [...natalIds] }
    })
  }
  const activeGreat = great[selectedGreat]
  const current = buildChain([activeGreat, currentYear, currentMonth, daily], at.getTime())
  const adjacent = [...new Set([great[0], great[1], great[selectedGreat - 1], great[selectedGreat + 1]])]
    .filter(period => period && period !== activeGreat).map(period => buildChain([period], Date.parse(period.from)).at(-1))
  const nextGreat = nextYear && great.find(period => contains(period, Date.parse(nextYear.from)))
  const next = nextYear ? buildChain([nextGreat, nextYear], Date.parse(nextYear.from)).slice(1)
    .filter(snapshot => !nextGreat || nextGreat.id !== activeGreat?.id || snapshot.period?.id !== nextGreat.id) : []
  const greatLuck = canonical.greatLuck.status === 'available' ? {
    status: 'available' as const, direction: canonical.greatLuck.value.direction,
    startInstant: canonical.greatLuck.value.startInstant,
    cards: canonical.greatLuck.value.cards.map(({ pillar, startInstant, endInstant }) => ({ pillar, startInstant, endInstant })),
  } : canonical.greatLuck
  return { referenceTime: at.toISOString(), timezone: zone, gender: birth.gender, calendar: canonical.chart.pillars,
    timePolicy: canonical.timePolicy, uncertainties: canonical.uncertainties, solarTerms: canonical.solarTerms, greatLuck,
    current, adjacent, next, nextYearParentGreatLuckId: nextGreat?.id }
}
