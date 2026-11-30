import { calculateEightCharWithoutBirthTime } from '../../calculateEightChar'
import type { BirthInput } from '../../canonical/types'
import { calculateTenGod } from '../../dayRelationships'
import type { LuckScopeState } from '../../judgment/core/luckScope'
import { significators } from '../../outcome/relationship/relationshipOutcome'
import { evaluateBirthReading, type BirthReadingOptions } from '../../product/readBirthChart'
import type { EarthlyBranch } from '../../twelveStages'
import { bounds } from '../semanticUnit'
import { periodIntent } from './periodIntent'

export type ReadingLocale = 'ko' | 'ja' | 'en'
const customerGoals = ['find_work', 'seek_responsibility', 'start_business', 'increase_income', 'study', 'form_relationship'] as const
export type PaidReadingInput = Pick<BirthReadingOptions, 'referenceTime' | 'monthlyWindowStart' | 'customerContext' | 'eventContext'> & {
  birth: BirthInput
  locale: ReadingLocale
  confirmedGoals?: readonly typeof customerGoals[number][]
}

const season = (branch: string) => [
  ['寅卯辰', 'wood'], ['巳午未', 'fire'], ['申酉戌', 'metal'], ['亥子丑', 'water'],
].find(([branches]) => branches.includes(branch))?.[1]

function judgmentReceipt<T extends { trace: unknown; provenance: unknown }>(judgment: T) {
  const { trace: _trace, provenance: _provenance, ...receipt } = judgment
  return receipt
}

function polarity(chart: ReturnType<typeof evaluateBirthReading>['judgment']['canonical']['chart']) {
  const confirmed = Object.values(chart.pillars).filter(pillar => pillar.status === 'confirmed')
  const yang = confirmed.flatMap(pillar => 'value' in pillar ? [...pillar.value.ganZhi] : [])
    .filter(symbol => '甲丙戊庚壬子寅辰午申戌'.includes(symbol)).length
  const yin = confirmed.length * 2 - yang
  return { yang, yin, unknown: 8 - yang - yin, allYang: yang === 8, allYin: yin === 8,
    dayStemYang: chart.pillars.day.status === 'confirmed'
      ? '甲丙戊庚壬'.includes(chart.pillars.day.value.stem) : null }
}

function routes(edges: readonly { id: string; from: string; to: string }[]) {
  const result: { participants: string[]; relationIds: string[] }[] = []
  function follow(participants: string[], relationIds: string[]) {
    const outgoing = edges.filter(edge => edge.from === participants.at(-1))
    if (!outgoing.length && relationIds.length) result.push({ participants, relationIds })
    for (const edge of outgoing) {
      if (!participants.includes(edge.to)) follow([...participants, edge.to], [...relationIds, edge.id])
    }
  }
  for (const from of new Set(edges.map(edge => edge.from))) {
    if (!edges.some(edge => edge.to === from)) follow([from], [])
  }
  return result.map(path => ({ ...path, targetId: path.participants.at(-1)! }))
}

function scopeEvidence(snapshot: LuckScopeState, dayStem: string, gender: BirthInput['gender']) {
  const { id, scope, parentScopeId, validity, patternContext, structuralSuccess, branchDamage,
    branchContexts, branchFacts, branchRelationEffects, branchRuntimeStates, formationFacts, rootFacts,
    rootStates, currentRoles, conditionalByeong, capacity, stemFacts, actualFunctions, policyRoles,
    stemEffectiveness, formulas, combinationEffects, inheritedRoleFunctions, luckEffectStates, runtimeStatus } = snapshot
  const incoming = branchContexts.find(item => item.position === 'luck' && snapshot.directEntityIds.includes(item.id)
    && snapshot.formationBranchPool.some(branch => branch.id === item.id && branch.scope === scope))
  const incomingStem = snapshot.incomingStem
  const active = new Set(snapshot.stemFunctionEffects.filter(item => item.kind === 'strengthen').map(item => item.relationFactId))
  const stemRoutes = routes(stemFacts.filter(fact => fact.action === 'generate' && active.has(fact.id))
    .map(fact => ({ id: fact.id, from: fact.source.id, to: fact.target.id })))
  const branchEdges = branchDamage.flowEdges ?? []
  const branchRoutes = routes(branchEdges.map(edge => ({ id: edge.id, from: edge.source.id, to: edge.target.id })))
  const confirmedBranchEdges = new Set(branchEdges.filter(edge => edge.confirmed).map(edge => edge.id))
  const palace = branchContexts.filter(item => item.position && item.position !== 'luck').map(item => ({
    ...item,
    palaceState: branchRuntimeStates.find(state => state.entityId === item.id),
    kinshipCandidates: item.tenGod ? significators(item.tenGod, gender) : [],
    structuralRoles: snapshot.roleHistory.filter(role => role.entityId === item.id).map(role => ({
      role, current: currentRoles.find(state => state.roleHistoryRef === role.roleStateId),
    })),
    damageAndProtection: branchDamage.paths.filter(path => path.sourceEntityId === item.id || path.targetEntityId === item.id
      || path.protection?.entityId === item.id),
    relations: branchFacts.filter(relation => relation.participants.includes(item.id)).map(relation => relation.id),
    effects: branchRelationEffects.filter(effect => effect.participants.includes(item.id)),
    roots: rootFacts.filter(root => root.branchEntityId === item.id),
  }))
  return { id, scope, parentScopeId, validity, runtimeStatus, patternContext, structuralSuccess, capacity,
    stemParticipants: snapshot.directStems.map(item => ({ ...item, kinshipCandidates: item.dayMaster ? [] : significators(item.tenGod, gender) })),
    stemFacts, actualFunctions, stemEffectiveness, formulas, combinationEffects, inheritedRoleFunctions,
    branchContexts, branchFacts, branchRelationEffects, formationFacts, branchDamage, palace, rootStates, rootFacts,
    currentRoles, conditionalByeong, policyRoles, luckEffectStates,
    stemFlow: { routes: stemRoutes.map(path => ({ ...path,
      targetRootState: rootStates.find(root => root.entityId === path.targetId)?.state,
      targetFunction: stemEffectiveness.find(state => state.entityId === path.targetId)?.currentFunction,
      targetIsManifestedYongShen: patternContext.effectiveManifestedYongShen.some(role => role.entityId === path.targetId),
    })) },
    branchFlow: { confirmedRoutes: routes(branchEdges.filter(edge => edge.confirmed)
      .map(edge => ({ id: edge.id, from: edge.source.id, to: edge.target.id }))),
    candidates: branchRoutes.map(path => ({ ...path,
      arrival: path.relationIds.every(id => confirmedBranchEdges.has(id)) ? 'confirmed' : 'unconfirmed',
      targetFunction: branchRuntimeStates.find(state => state.entityId === path.targetId)?.state,
    })), edges: branchEdges.map(edge => ({ id: edge.id, sourceId: edge.source.id, targetId: edge.target.id,
      reachable: edge.reachable, confirmed: edge.confirmed, evidenceRefs: edge.evidenceRefs })) },
    season: scope === 'greatLuck' && incoming ? season(incoming.branch) : undefined,
    periodIntent: ['yearlyLuck', 'monthlyLuck', 'dailyLuck'].includes(scope) && incoming ? {
      stemId: incomingStem?.id, stem: incomingStem?.stem,
      stemTenGod: incomingStem && calculateTenGod(dayStem, incomingStem.stem),
      branchId: incoming.id, branch: incoming.branch, branchTenGod: incoming.tenGod,
      candidates: periodIntent(incomingStem?.tenGod, incoming.tenGod),
      status: 'candidate_only',
    } : undefined,
  }
}

function referenceDay(referenceTime: string) {
  const date = new Date(Date.parse(referenceTime) + 9 * 3600_000)
  const year = date.getUTCFullYear(), month = date.getUTCMonth() + 1, day = date.getUTCDate()
  const from = Date.UTC(year, month - 1, day) - 9 * 3600_000
  const pillar = calculateEightCharWithoutBirthTime({ year, month, day }).day
  const id = `paid-reference-day:${date.toISOString().slice(0, 10)}`
  return { pillar: { stem: { id: `${id}:stem`, value: pillar[0] }, branch: { id: `${id}:branch`, value: pillar[1] as EarthlyBranch } },
    validity: { periodId: id, from: { kind: 'exact' as const, instant: new Date(from).toISOString() },
      to: { kind: 'exact' as const, instant: new Date(from + 86400_000).toISOString() } } }
}

export function buildReadingEvidence(input: PaidReadingInput, dailyLuck = referenceDay(input.referenceTime)) {
  const { birth, locale, referenceTime, confirmedGoals, customerContext, eventContext, monthlyWindowStart } = input
  const gender = birth.gender === '女性' || birth.gender === '男性' ? birth.gender : undefined
  const goals = customerGoals.filter(goal => Array.isArray(confirmedGoals) && confirmedGoals.includes(goal))
  const { assembly, judgment, natal, personality, evaluatedLuckScopes, eventTiming } = evaluateBirthReading({ ...birth, gender }, {
    customerContext, eventContext, monthlyWindowStart, referenceTime,
    productScope: 'premium', dailyLuck, stemReachPolicy: 'intervening-control-v1',
  })
  const { canonical } = judgment
  const day = canonical.chart.pillars.day
  if (day.status !== 'confirmed') throw new Error('Confirmed day required')
  const snapshots = [...judgment.judgmentCore, ...evaluatedLuckScopes.map(item => item.snapshot),
    ...(judgment.luck.monthlyWindow ?? []).flatMap(item => item.judgmentCore ? [item.judgmentCore] : [])]
  const currentScopes = new Set(judgment.judgmentCore.map(item => item.id))
  const scopes = [...new Map(snapshots.map(item => [item.id, item])).values()].map(snapshot => {
    const publication = assembly.temporalSnapshots?.find(item => item.id === snapshot.id)
    const period = bounds(publication?.validity)
    const placement = snapshot.scope === 'natal' ? 'natal' : currentScopes.has(snapshot.id) ? 'current'
      : snapshot.scope === 'monthlyLuck' ? 'evaluated_month' : period && period[1] <= canonical.context.referenceTime ? 'previous' : 'next'
    return { ...scopeEvidence(snapshot, day.value.stem, gender), publicationPeriod: period, placement }
  })
  const outcomes = [...(assembly.temporalMoneyOutcomes ?? []), ...(assembly.transitionOutcomes ?? []),
    ...(assembly.temporalRelationshipOutcomes ?? []), ...(assembly.workStudyOutcomes ?? [])]
  const semanticUnits = assembly.semanticUnits.filter(unit => unit.status === 'ready' && unit.meaningRef.producer !== 'canonical'
    && unit.topic !== 'health')
  const factIndex = judgment.diagnostics.facts.filter(fact => fact.canonicalPointer.startsWith('/chart/')
    || /^\/(greatLuck|yearlyLuck|monthlyLuck)\//u.test(fact.canonicalPointer))
    .map(({ id, canonicalPointer, assessment, evidenceIds }) => ({ id, canonicalPointer, assessment, evidenceIds }))
  return {
    version: 'filune-hybrid-evidence-1', locale, referenceTime: canonical.context.referenceTime,
    versions: { calculation: canonical.context.calculationVersion, engine: 'hybrid-direction-1',
      authority: ['A_rev179', 'A_rev180 (draft evaluator input)', 'C_rev215', 'D_rev152', '25-7_rev16'] },
    chart: canonical.chart, gender, confirmedCustomerContext: assembly.customerReadingContext, confirmedCustomerGoals: goals,
    polarity: { ...polarity(canonical.chart), interpretationStatus: 'unconfirmed',
      sourceIds: ['master-11:section-1', 'primary-07:L497'] },
    natalJudgments: { pattern: judgmentReceipt(judgment.natal.pattern), yongShen: judgment.natal.yongShen.map(judgmentReceipt),
      sangShen: judgment.natal.sangShen.map(judgmentReceipt), byeong: judgment.natal.byeong.judgments.map(judgmentReceipt),
      guEung: judgment.natal.guEung.roleStates },
    personality: { natal, current: personality && 'natal' in personality ? {
      facts: personality.currentFacts, temporaryFacts: personality.temporaryFacts, modifiers: personality.structuralRoleModifiers,
    } : undefined },
    scopes: scopes.map(scope => ({
      ...scope,
      periodIntent: scope.periodIntent && { ...scope.periodIntent,
        candidateId: `intent:${scope.id}`,
        relatedOutcomeRefs: outcomes.filter(outcome => outcome.scopeId === scope.id && outcome.certainty !== 'deferred'
          && (outcome.domain === 'money' || outcome.domain === 'work'))
          .map(outcome => outcome.id),
        goalSpecificVerdict: 'unconfirmed_without_matching_outcome',
        scopeSupportPathIds: scope.actualFunctions.filter(item => item.structuralEffect?.currentlyEffective && item.direction === 'favorable').map(item => item.relationFactId),
        scopeInterferencePathIds: scope.actualFunctions.filter(item => item.structuralEffect?.currentlyEffective && item.direction === 'unfavorable').map(item => item.relationFactId),
      },
    })), outcomes, eventTiming: eventTiming?.facts ?? [], semanticUnits, factIndex,
    approvedMeanings: assembly.structuralExplanationUnits,
    limits: ['An unconfirmed branch route does not establish arrival. Even confirmed arrival does not establish strength.',
      'Period intent candidates are distinct from customer facts and outcomes.',
      'Only publicationPeriod permits a dated claim. Never extrapolate an unevaluated period.'],
  }
}

export type ReadingEvidence = ReturnType<typeof buildReadingEvidence>
