import type { buildNatalPersonality } from '../../personality'
import { TEN_GOD_PROFILES } from '../../personality/knowledge/tenGodProfiles'
import { TEN_GOD_TO_PERSONALITY_ID } from '../../personality/types'
import type { scopeEvidence } from './evidence'

type Scope = ReturnType<typeof scopeEvidence> & { publicationPeriod?: readonly [string, string] }
type Natal = ReturnType<typeof buildNatalPersonality>
type BalanceFinding = { actorId: string; kind: 'excess' | 'deficiency'; ids: readonly string[] }

export function assessedBalance(scope: Scope) {
  return [...scope.reviewedBalance, ...scope.actualFunctions.flatMap<BalanceFinding>(actual => {
    if (!actual.structuralEffect?.currentlyEffective) return []
    const fact = scope.stemFacts.find(item => item.id === actual.relationFactId)
    if (!fact) return []
    const ids = [actual.relationFactId, ...(actual.conditionEvidence ?? [])]
    if ('flowConstraint' in actual && actual.flowConstraint === 'excessive_resource_and_day')
      return [{ actorId: fact.source.id, kind: 'excess' as const, ids }]
    if (actual.policyId === 'FOOD-07')
      return [{ actorId: fact.target.id, kind: 'excess' as const, ids }]
    if (actual.policyId === 'RES-06')
      return [{ actorId: fact.target.id, kind: 'deficiency' as const, ids }]
    return []
  })]
}

export function refinePersonality(natal: Natal | undefined, scopes: readonly Scope[]) {
  const origin = scopes.find(scope => scope.scope === 'natal')
  if (!natal || !origin) return undefined
  const month = origin.palace.find(branch => branch.position === 'month')
  const knownPressure = origin.damagePaths.filter(path => path.state === 'active')
  const balance = assessedBalance(origin)
  const tenGods = natal.tenGodStates.map(state => {
    const occurrences = natal.occurrences.filter(item => item.tenGod === state.tenGod)
    const stems = origin.stemParticipants.filter(item => !item.dayMaster && TEN_GOD_TO_PERSONALITY_ID[item.tenGod] === state.tenGod)
    const branches = origin.palace.filter(item => item.tenGod && TEN_GOD_TO_PERSONALITY_ID[item.tenGod] === state.tenGod)
    const live = stems.filter(item => ['operating', 'strengthened', 'reduced'].includes(item.currentFunction ?? ''))
    const rooted = live.filter(item => ['present', 'strengthened'].includes(item.rootState ?? ''))
    const driving = branches.filter(branch => branch.id === month?.id || branch.outgoingConfirmedSupport.length
      || origin.branchDamage.mainActions?.some(path => path.confirmed && path.source.id === branch.id))
    const actorIds = new Set([...stems, ...branches].map(item => item.id))
    const activeHarm = knownPressure.filter(path => actorIds.has(path.sourceEntityId))
    const constrained = stems.filter(item => item.rootState === 'absent' || item.rootState === 'weakened' || item.currentFunction === 'inactive')
    const profile = TEN_GOD_PROFILES[state.tenGod]
    const relevant = state.occurrence !== 'undetermined'
    const assessed = (kind: 'excess' | 'deficiency') => [...new Set(balance.filter(item => item.kind === kind
      && actorIds.has(item.actorId)).flatMap(item => item.ids))]
    const excessEvidenceRefs = assessed('excess')
    const deficiencyEvidenceRefs = assessed('deficiency')
    return {
      tenGod: state.tenGod, occurrence: state.occurrence, occurrenceIds: occurrences.map(item => item.id),
      channel: month?.tenGod && TEN_GOD_TO_PERSONALITY_ID[month.tenGod] === state.tenGod ? 'month_command'
        : rooted.length || driving.length ? 'established_expression'
          : live.length ? 'visible_with_limits' : stems.length ? 'stopped_or_unresolved' : 'context_only',
      establishedIds: [...rooted, ...driving].map(item => item.id),
      limits: constrained.map(item => ({ id: item.id, root: item.rootState, function: item.currentFunction })),
      activeHarmRefs: activeHarm.flatMap(path => path.relationRefs),
      excessEvidenceRefs, deficiencyEvidenceRefs,
      traits: relevant ? {
        sourceRefs: profile.evidenceNotes.filter(note => note.sourceRef).map(note => ({ fields: note.fields, source: note.sourceRef })),
        basic: state.occurrence === 'present' ? profile.ordinaryExpression : [],
        constructive: state.occurrence === 'present' ? profile.productiveExpression : [],
        adverse: state.occurrence === 'present' ? profile.cautionPatterns : [],
        excessReference: profile.excessiveExpression,
        deficiencyReference: profile.deficientExpression,
        appliedExcess: excessEvidenceRefs.length ? profile.excessiveExpression : [],
        appliedDeficiency: deficiencyEvidenceRefs.length ? profile.deficientExpression : [],
        absenceReference: state.occurrence === 'absent' ? profile.deficientExpression : [],
        unsupportedModeWhenAbsent: state.occurrence === 'absent' ? profile.coreDrive : [],
      } : undefined,
    }
  })
  const resourcesAbsent = tenGods.filter(item => item.tenGod === '正印' || item.tenGod === '偏印')
    .every(item => item.occurrence === 'absent')
  return { dayPillarFactIds: natal.dayPillarModifier.factIds, tenGods,
    resourceAbsence: resourcesAbsent ? { scopeId: origin.id, sourceRefs: ['personality-십성:L1487,L1260-L1296'],
      interpretation: 'The natal chart supplies no direct resource marker for receptive learning or formal guidance. Check early periods and independent output-based research before interpreting learning support.' } : undefined,
    periods: scopes.filter(scope => scope.scope !== 'natal' && scope.publicationPeriod).flatMap(scope =>
      scope.stemParticipants.filter(stem => !stem.dayMaster && stem.scope === scope.scope).map(stem => ({
        scopeId: scope.id, stemId: stem.id, tenGod: stem.tenGod, root: stem.rootState, function: stem.currentFunction,
        roles: stem.roleDecisionIds, sourceScope: scope.scope,
      }))),
  }
}
