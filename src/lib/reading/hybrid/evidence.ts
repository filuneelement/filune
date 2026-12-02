import { calculateEightCharWithoutBirthTime } from '../../calculateEightChar'
import type { BirthInput } from '../../canonical/types'
import { calculateTenGod } from '../../dayRelationships'
import { HIDDEN_STEM_ROLE_TABLE } from '../../hiddenStemRoleTable'
import type { LuckScopeState } from '../../judgment/core/luckScope'
import { evaluateBirthReading, type BirthReadingOptions } from '../../product/readBirthChart'
import { calculateTwelveStage, type EarthlyBranch, type HeavenlyStem } from '../../twelveStages'
import { bounds } from '../semanticUnit'
import { generalPeriodIntent, periodIntent } from './periodIntent'
import { interpretationKnowledge } from './interpretationKnowledge'
import { primaryKinship, readingKinship } from './kinship'
import { refinePersonality } from './personalityRefinement'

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

export function polarity(chart: ReturnType<typeof evaluateBirthReading>['judgment']['canonical']['chart'],
  gender?: BirthInput['gender'], natal?: ReturnType<typeof scopeEvidence>) {
  const confirmed = Object.values(chart.pillars).filter(pillar => pillar.status === 'confirmed')
  const yang = confirmed.flatMap(pillar => 'value' in pillar ? [...pillar.value.ganZhi] : [])
    .filter(symbol => '甲丙戊庚壬子寅辰午申戌'.includes(symbol)).length
  const yin = confirmed.length * 2 - yang
  const dayRoot = natal?.capacityBasis?.dayRoot
  const adjustment = yang === 8
    ? { status: 'conditional', tendency: 'outward_energy', sourceId: 'personality-십성:L1526',
      leadership: gender === '女性' ? { status: 'conditional', requires: 'very_strong_day_master_root',
        observedRoot: dayRoot?.state, sourceId: 'primary-07:L497' } : undefined }
    : yin === 8 ? { status: 'conditional', tendency: 'internal_consolidation_and_receptivity',
      sourceId: 'personality-십성:L1526', requires: 'consistent_with_adjudicated_personality' }
      : { status: 'unconfirmed', distribution: yang + yin === 8 ? 'mixed' : 'incomplete' }
  return { yang, yin, unknown: 8 - yang - yin, allYang: yang === 8, allYin: yin === 8,
    adjustment,
    dayStemYang: chart.pillars.day.status === 'confirmed'
      ? '甲丙戊庚壬'.includes(chart.pillars.day.value.stem) : null }
}

function routes(edges: readonly { id: string; from: string; to: string }[]) {
  const result: { participants: string[]; relationIds: string[] }[] = []
  function follow(participants: string[], relationIds: string[]) {
    const outgoing = edges.filter(edge => edge.from === participants.at(-1) && !participants.includes(edge.to))
    if (!outgoing.length && relationIds.length) result.push({ participants, relationIds })
    for (const edge of outgoing) {
      follow([...participants, edge.to], [...relationIds, edge.id])
    }
  }
  for (const from of new Set(edges.map(edge => edge.from))) {
    if (!edges.some(edge => edge.to === from)) follow([from], [])
  }
  const covered = new Set(result.flatMap(path => path.relationIds))
  for (const edge of edges) if (!covered.has(edge.id)) {
    const first = result.length
    follow([edge.from, edge.to], [edge.id])
    for (const path of result.slice(first)) for (const id of path.relationIds) covered.add(id)
  }
  return result.map(path => ({ ...path, targetId: path.participants.at(-1)! }))
}

export function scopeEvidence(snapshot: LuckScopeState, dayStem: string, gender: BirthInput['gender']) {
  const { id, scope, parentScopeId, validity, patternContext, structuralSuccess, branchDamage,
    branchContexts, branchFacts, branchRelationEffects, branchRuntimeStates, formationFacts, rootFacts,
    rootStates, currentRoles, conditionalByeong, capacity, stemFacts, actualFunctions, policyRoles,
    stemEffectiveness, formulas, combinationEffects, inheritedRoleFunctions, luckEffectStates, runtimeStatus } = snapshot
  const incoming = branchContexts.find(item => item.position === 'luck' && snapshot.directEntityIds.includes(item.id)
    && snapshot.formationBranchPool.some(branch => branch.id === item.id && branch.scope === scope))
  const incomingStem = snapshot.incomingStem
  const peerFormationRefs = incoming ? formationFacts.filter(formation => formation.participants.includes(incoming.id)
    && formation.participants.some(id => id !== incoming.id && snapshot.directEntityIds.includes(id)
      && branchContexts.some(branch => branch.id === id && ['比肩', '劫財'].includes(branch.tenGod ?? ''))))
    .map(formation => formation.id) : []
  const active = new Set(snapshot.stemFunctionEffects.filter(item => item.kind === 'strengthen').map(item => item.relationFactId))
  const stemRoutes = routes(stemFacts.filter(fact => fact.action === 'generate' && active.has(fact.id))
    .map(fact => ({ id: fact.id, from: fact.source.id, to: fact.target.id })))
  const branchEdges = branchDamage.flowEdges ?? []
  const branchRoutes = routes(branchEdges.map(edge => ({ id: edge.id, from: edge.source.id, to: edge.target.id })))
  const confirmedBranchEdges = new Set(branchEdges.filter(edge => edge.confirmed).map(edge => edge.id))
  const confirmedBranchRoutes = routes(branchEdges.filter(edge => edge.confirmed)
    .map(edge => ({ id: edge.id, from: edge.source.id, to: edge.target.id })))
  const actualById = new Map(actualFunctions.map(actual => [actual.relationFactId, actual]))
  const command = branchContexts.find(item => item.position === 'month')
  const roleDecisions = snapshot.roleEngine.roleHistory.map(role => ({
    ...role, current: snapshot.roleEngine.currentRoles.find(state => state.roleId === role.roleId),
  }))
  const pressureResolution = actualFunctions.flatMap(actual => {
    const relief = actual.structuralEffect?.mitigatedBy
    const controller = relief && snapshot.directStems.find(stem => stem.id === relief.protectorId)
    if (!relief || !controller) return []
    const mechanism = controller.tenGod === '食神' ? 'own_practiced_skill'
      : controller.tenGod === '傷官' ? 'own_adaptive_skill'
      : ['印綬', '偏印'].includes(controller.tenGod) ? 'knowledge_or_experienced_support' : undefined
    return mechanism ? [{ mechanism, actorId: controller.id, pressurePathId: actual.relationFactId,
      evidenceIds: relief.evidenceRefs, burdenRemains: actual.structuralEffect?.currentlyEffective === true,
      creditRecipient: 'unconfirmed' }] : []
  })
  const combinationDecisions = stemFacts.filter(fact => fact.action === 'combine').map(fact => {
    const [a, b] = [fact.source, fact.target]
    const positions = new Set([a.position, b.position])
    const application = snapshot.combinationEffects.find(effect => effect.currentlyEffective
      && effect.participants.includes(a.id) && effect.participants.includes(b.id))
    const directionalControls = stemFacts.filter(edge => edge.action === 'control' &&
      ((edge.source.id === a.id && edge.target.id === b.id) || (edge.source.id === b.id && edge.target.id === a.id)))
      .map(edge => ({ id: edge.id, sourceId: edge.source.id, targetId: edge.target.id, actual: actualById.get(edge.id)?.function }))
    const authority = a.scope === 'natal' && b.scope === 'natal'
      ? a.dayMaster || b.dayMaster ? 'OP-T04' : positions.has('year') && positions.has('time') ? 'OP-T02' : undefined
      : undefined
    return { id: fact.id, sourceId: a.id, targetId: b.id, authority, application, directionalControls,
      state: application ? 'effective' : authority === 'OP-T02' ? 'formal_incomplete' : 'no_effective_application' }
  })
  const palace = branchContexts.filter(item => item.position && item.position !== 'luck').map(item => ({
    ...item,
    palaceState: branchRuntimeStates.find(state => state.entityId === item.id),
    kinshipCandidates: item.tenGod ? readingKinship(item.tenGod, gender) : [],
    commandRole: item.id === command?.id && patternContext.branchPattern && runtimeStatus === 'resolved'
      ? { role: 'branch_month_command', tenGod: patternContext.branchPattern, evidenceId: patternContext.id } : undefined,
    effectiveRoles: roleDecisions.filter(role => role.entityId === item.id),
    outgoingConfirmedSupport: branchEdges.filter(edge => edge.source.id === item.id && edge.confirmed).map(edge => edge.id),
    incomingConfirmedSupport: branchEdges.filter(edge => edge.target.id === item.id && edge.confirmed).map(edge => edge.id),
    rootEffects: rootStates.filter(state => rootFacts.some(root => root.branchEntityId === item.id && root.stemEntityId === state.entityId)),
    structuralRoles: snapshot.roleHistory.filter(role => role.entityId === item.id).map(role => ({
      role, current: currentRoles.find(state => state.roleHistoryRef === role.roleStateId),
    })),
    damageAndProtection: branchDamage.paths.filter(path => path.sourceEntityId === item.id || path.targetEntityId === item.id
      || path.protection?.entityId === item.id),
    protectionPaths: branchDamage.protectivePaths.filter(path => path.entityId === item.id),
    relations: branchFacts.filter(relation => relation.participants.includes(item.id)).map(relation => relation.id),
    effects: branchRelationEffects.filter(effect => effect.participants.includes(item.id)),
    roots: rootFacts.filter(root => root.branchEntityId === item.id),
  }))
  const observedPath = (fact: typeof stemFacts[number]) => {
    const actual = actualById.get(fact.id)
    return { relationId: fact.id, sourceId: fact.source.id, targetId: fact.target.id, action: fact.action,
      function: actual?.function, direction: actual?.direction, policyId: actual?.policyId,
      block: actual?.structuralEffect?.blockedBy, mitigation: actual?.structuralEffect?.mitigatedBy }
  }
  const stoppedCombinations = combinationDecisions.flatMap(decision => {
    if (decision.application?.effect !== 'stopped') return []
    const members = decision.application.participants
    return [{
      combinationId: decision.id, participants: members,
      formula: formulas.find(item => item.id === decision.application?.sourceFormulaFactId)?.formulaType,
      stoppedPaths: stemFacts.filter(fact => fact.action !== 'combine'
        && actualById.get(fact.id)?.structuralEffect?.blockedBy?.kind === 'stopped_participant'
        && (members.includes(fact.source.id) || members.includes(fact.target.id))).map(observedPath),
      priorFunction: 'consult_earlier_evaluated_scope', creditRecipient: 'unconfirmed',
    }]
  })
  const earningEnvironment = stemFacts.filter(fact => fact.action === 'generate' && ['食神', '傷官'].includes(fact.source.tenGod)
    && ['正財', '偏財'].includes(fact.target.tenGod) && active.has(fact.id)
    && patternContext.effectiveManifestedYongShen.some(role => role.entityId === fact.source.id)
    && actualById.get(fact.id)?.structuralEffect?.currentlyEffective
    && ['operating', 'reduced'].includes(actualById.get(fact.id)?.function ?? ''))
    .map(fact => ({ ...observedPath(fact), skill: fact.source.tenGod }))
  const branchEarning = branchEdges.flatMap(feed => {
    if (!feed.confirmed || !['正財', '偏財'].includes(feed.target.god) || !['食神', '傷官'].includes(feed.source.god)) return []
    const rootIds = rootFacts.filter(root => root.branchEntityId === feed.target.id
      && snapshot.directStems.some(stem => stem.id === root.stemEntityId && ['正財', '偏財'].includes(stem.tenGod))
      && stemEffectiveness.some(state => state.entityId === root.stemEntityId && ['operating', 'reduced'].includes(state.currentFunction))
      && rootStates.some(state => state.entityId === root.stemEntityId && ['present', 'strengthened'].includes(state.state))).map(root => root.id)
    return [{ relationIds: [feed.id], sourceId: feed.source.id, targetId: feed.target.id, skill: feed.source.god,
      rootIds, sourceRestrictionRefs: feed.sourceRestrictionRefs,
      interferenceRefs: branchDamage.paths.flatMap((path, index) => path.targetEntityId === feed.target.id
        && path.damagedFunction === 'branch_wealth' ? [`branch-effect:${id}:${index}`] : []) }]
  })
  const earningActivityRefs = incoming ? [...new Set(branchEarning.flatMap(path => {
    const bridge = branchEdges.find(edge => edge.confirmed && edge.source.id === incoming.id
      && edge.target.id === path.sourceId && ['比肩', '劫財'].includes(edge.source.god))
    return (path.targetId === incoming.id || path.sourceId === incoming.id || bridge)
      ? [...path.relationIds, ...(bridge ? [bridge.id] : [])].map(ref => `flow:${id}:${ref}`) : []
  }))] : []
  return { id, scope, parentScopeId, validity, runtimeStatus, patternContext, structuralSuccess, capacity,
    incomingPillar: incomingStem && incoming ? incomingStem.stem + incoming.branch : undefined,
    roleDecisions, combinationDecisions, pressureResolution,
    structuralInterpretation: {
      stoppedCombinations, earningEnvironment, branchEarning,
      formationFunctions: formationFacts.flatMap(formation => formation.participants.flatMap(entityId => {
        const branch = branchContexts.find(item => item.id === entityId)
        if (!branch?.tenGod) return []
        const reinforcedTenGod = calculateTenGod(dayStem, formation.elementStem)
        const mainControlRefs = (branchDamage.mainActions ?? []).filter(edge => edge.confirmed && edge.source.id === entityId).map(edge => edge.id)
        return [{ formationId: formation.id, entityId, originalTenGod: branch.tenGod, reinforcedTenGod,
          independentSupportRefs: branchEdges.filter(edge => edge.confirmed && edge.source.id === entityId).map(edge => edge.id),
          mainControlRefs,
          functionalChange: branch.tenGod === '正官' && ['比肩', '劫財'].includes(reinforcedTenGod)
            ? 'officer_participates_in_peer_strength'
            : ['印綬', '偏印'].includes(branch.tenGod) && ['比肩', '劫財'].includes(reinforcedTenGod)
              ? 'resource_participates_in_peer_strength' : 'participates_in_formation' }]
      })),
      rootedBranchEarning: branchEarning.filter(path => path.rootIds.length),
      flowReceivers: [
        ...stemRoutes.map(route => ({
          axis: 'stem', entityId: route.targetId, receivingRelationIds: route.relationIds,
          relatedDamageRefs: snapshot.roleEngine.damagePaths.filter(path =>
            path.sourceEntityId === route.targetId || path.targetEntityId === route.targetId).flatMap(path => path.relationRefs),
        })),
        ...confirmedBranchRoutes.map(route => ({
          axis: 'branch', entityId: route.targetId, receivingRelationIds: route.relationIds,
          relatedDamageRefs: branchDamage.paths.filter(path =>
            path.sourceEntityId === route.targetId || path.targetEntityId === route.targetId).flatMap(path => path.relationRefs),
        })),
      ],
      functionalConvergence: [
        ...snapshot.directStems.flatMap(stem => {
          const feeds = stemFacts.filter(fact => fact.target.id === stem.id && fact.action === 'generate' && active.has(fact.id))
          if (new Set(feeds.map(feed => feed.source.id)).size < 2) return []
          return [{ axis: 'stem', receiverId: stem.id, tenGod: stem.tenGod, incomingRefs: feeds.map(feed => feed.id),
            root: rootStates.find(root => root.entityId === stem.id)?.state,
            outgoing: stemFacts.filter(fact => fact.source.id === stem.id && actualById.get(fact.id)?.structuralEffect?.currentlyEffective)
              .map(observedPath) }]
        }),
        ...branchContexts.flatMap(branch => {
          const feeds = branchEdges.filter(edge => edge.confirmed && edge.target.id === branch.id)
          if (new Set(feeds.map(feed => feed.source.id)).size < 2) return []
          return [{ axis: 'branch', receiverId: branch.id, tenGod: branch.tenGod, incomingRefs: feeds.map(feed => feed.id),
            outgoing: [...branchEdges, ...(branchDamage.mainActions ?? [])].filter(edge => edge.confirmed && edge.source.id === branch.id)
              .map(edge => ({ relationId: edge.id, targetId: edge.target.id, action: edge.action })) }]
        }),
      ],
      officers: snapshot.directStems.filter(stem => ['正官', '偏官'].includes(stem.tenGod)).map(stem => ({
        entityId: stem.id, tenGod: stem.tenGod, root: rootStates.find(root => root.entityId === stem.id),
        current: stemEffectiveness.find(state => state.entityId === stem.id)?.currentFunction,
        paths: stemFacts.filter(fact => fact.source.id === stem.id || fact.target.id === stem.id).map(observedPath),
        roles: roleDecisions.filter(role => role.entityId === stem.id).map(role => role.roleId),
      })),
      family: (['mother', 'father', 'partner', 'child'] as const).map(referent => ({
        referent,
        palaceIds: palace.filter(item => referent === 'partner' ? item.position === 'day'
          : referent === 'child' ? item.position === 'time' : ['year', 'month'].includes(item.position ?? '')).map(item => item.id),
        stemIds: snapshot.directStems.filter(stem => !stem.dayMaster && readingKinship(stem.tenGod, gender).includes(referent)).map(stem => stem.id),
        branchIds: palace.filter(item => item.kinshipCandidates.includes(referent)).map(item => item.id),
      })),
    },
    byeongStatus: snapshot.roleEngine.byeongStatus, guEungStatus: snapshot.roleEngine.guEungStatus,
    resolutionPaths: snapshot.roleEngine.resolutionPaths, damagePaths: snapshot.roleEngine.damagePaths,
    capacityBasis: snapshot.capacityBasis, reviewedBalance: snapshot.reviewedBalance,
    stemParticipants: snapshot.directStems.map(item => ({ ...item, kinshipCandidates: item.dayMaster ? [] : readingKinship(item.tenGod, gender),
      rootState: rootStates.find(root => root.entityId === item.id)?.state,
      monthStage: command ? calculateTwelveStage(item.stem as HeavenlyStem, command.branch) : undefined,
      rootStages: rootFacts.filter(root => root.stemEntityId === item.id).flatMap(root => {
        const branch = branchContexts.find(branch => branch.id === root.branchEntityId)
        return branch ? [{ rootId: root.id, stage: calculateTwelveStage(item.stem as HeavenlyStem, branch.branch) }] : []
      }),
      currentFunction: stemEffectiveness.find(state => state.entityId === item.id)?.currentFunction,
      roleDecisionIds: roleDecisions.filter(role => role.entityId === item.id).map(role => role.roleId) })),
    stemFacts, actualFunctions, stemEffectiveness, formulas, combinationEffects, inheritedRoleFunctions,
    branchContexts, branchFacts, branchRelationEffects, branchRuntimeStates, formationFacts, branchDamage, palace, rootStates, rootFacts,
    currentRoles, conditionalByeong, policyRoles, luckEffectStates,
    stemFlow: { routes: stemRoutes.map(path => ({ ...path,
      targetRootState: rootStates.find(root => root.entityId === path.targetId)?.state,
      targetFunction: stemEffectiveness.find(state => state.entityId === path.targetId)?.currentFunction,
      targetIsManifestedYongShen: patternContext.effectiveManifestedYongShen.some(role => role.entityId === path.targetId),
    })) },
    branchFlow: { confirmedRoutes: confirmedBranchRoutes,
    candidates: branchRoutes.map(path => ({ ...path,
      arrival: path.relationIds.every(id => confirmedBranchEdges.has(id)) ? 'confirmed' : 'unconfirmed',
      targetFunction: branchRuntimeStates.find(state => state.entityId === path.targetId)?.state,
    })), edges: branchEdges.map(edge => ({ id: edge.id, sourceId: edge.source.id, targetId: edge.target.id,
      reachable: edge.reachable, confirmed: edge.confirmed, evidenceRefs: edge.evidenceRefs,
      sourceRestrictionRefs: edge.sourceRestrictionRefs })) },
    season: scope === 'greatLuck' && incoming ? season(incoming.branch) : undefined,
    incomingHiddenKinship: scope === 'greatLuck' && incoming ? HIDDEN_STEM_ROLE_TABLE[incoming.branch].flatMap(item => {
      const tenGod = calculateTenGod(dayStem, item.stem)
      const referents = readingKinship(tenGod, gender)
      return referents.length ? [{ ...item, tenGod, referents, branchId: incoming.id,
        activeRootRefs: rootFacts.filter(root => root.branchEntityId === incoming.id && root.hiddenStem === item.stem)
          .filter(root => stemEffectiveness.some(stem => stem.entityId === root.stemEntityId && stem.currentFunction !== 'inactive'))
          .map(root => root.id) }] : []
    }) : undefined,
    periodIntent: scope !== 'natal' && incoming ? {
      stemId: incomingStem?.id, stem: incomingStem?.stem,
      stemTenGod: incomingStem && calculateTenGod(dayStem, incomingStem.stem),
      branchId: incoming.id, branch: incoming.branch, branchTenGod: incoming.tenGod,
      candidates: periodIntent(incomingStem?.tenGod, incoming.tenGod, peerFormationRefs, earningActivityRefs),
      generalCandidates: generalPeriodIntent(incomingStem?.tenGod, incoming.tenGod),
      externalSituation: { status: 'unconfirmed', fromCustomerContext: false },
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
  const { assembly, judgment, natal, personality, evaluatedLuckScopes, childhoodLuck, eventTiming } = evaluateBirthReading({ ...birth, gender }, {
    customerContext, eventContext, monthlyWindowStart, referenceTime,
    productScope: 'premium', dailyLuck, stemReachPolicy: 'intervening-control-v1', includeChildhoodDaewoon: true,
  })
  const { canonical } = judgment
  const day = canonical.chart.pillars.day
  if (day.status !== 'confirmed') throw new Error('Confirmed day required')
  const snapshots = [...judgment.judgmentCore, ...evaluatedLuckScopes.map(item => item.snapshot),
    ...childhoodLuck.map(item => item.snapshot),
    ...(judgment.luck.monthlyWindow ?? []).flatMap(item => item.judgmentCore ? [item.judgmentCore] : [])]
  const currentScopes = new Set(judgment.judgmentCore.map(item => item.id))
  const childhoodScopes = new Set(childhoodLuck.map(item => item.snapshot.id))
  const adjacentScopes = new Set(evaluatedLuckScopes.map(item => item.snapshot.id))
  const scopes = [...new Map(snapshots.map(item => [item.id, item])).values()].map(snapshot => {
    const publication = assembly.temporalSnapshots?.find(item => item.id === snapshot.id)
    const childhood = childhoodScopes.has(snapshot.id)
    const period = bounds(publication?.validity) ?? (childhood ? bounds(snapshot.validity) : undefined)
    const placement = snapshot.scope === 'natal' ? 'natal' : currentScopes.has(snapshot.id) ? 'current'
      : childhood && !adjacentScopes.has(snapshot.id) ? 'childhood'
        : snapshot.scope === 'monthlyLuck' ? 'evaluated_month' : period && period[1] <= canonical.context.referenceTime ? 'previous' : 'next'
    return { ...scopeEvidence(snapshot, day.value.stem, gender), publicationPeriod: period, placement, childhood }
  })
  const outcomes = [...(assembly.temporalMoneyOutcomes ?? []), ...(assembly.transitionOutcomes ?? []),
    ...(assembly.temporalRelationshipOutcomes ?? []), ...(assembly.workStudyOutcomes ?? [])]
  const wealthAttribution = outcomes.flatMap(outcome => {
    if (outcome.domain !== 'money' || !('result' in outcome) || !outcome.currentlyEffective || outcome.certainty === 'deferred') return []
    if (!['skill_and_output', 'ingenuity_and_expression', 'retention_supported_by_protection', 'wealth_can_be_divided_or_flow_out'].includes(outcome.result)) return []
    return [{ outcomeId: outcome.id, mechanism: outcome.result, scopeId: outcome.scopeId,
      participantIds: outcome.sourceParticipantIds, relationIds: outcome.sourceRelationIds,
      direction: 'direction' in outcome ? outcome.direction : undefined, recipient: 'unconfirmed' }]
  })
  function scopedGoals(scope: typeof scopes[number]) {
    const intent = scope.periodIntent
    if (!intent?.candidates.length) return []
    const ids = [intent.stemId, intent.branchId]
    return (['work', 'money'] as const).filter(domain => domain === 'work'
      || intent.candidates.some(candidate => candidate.domain === 'wealth_and_work')).map(domain => {
      const matched = outcomes.filter(outcome => outcome.scopeId === scope.id && outcome.domain === domain
        && outcome.certainty !== 'deferred' && outcome.currentlyEffective && !!outcome.period
        && outcome.sourceParticipantIds.some(id => ids.includes(id)) && 'direction' in outcome
        && (domain === 'work' || ['money_acquisition', 'money_related_problem'].includes(outcome.semanticType)))
      const supporting = matched.filter(outcome => 'direction' in outcome && outcome.direction === 'favorable')
      const interference = matched.filter(outcome => 'direction' in outcome && outcome.direction === 'unfavorable')
      return { domain, supporting: supporting.map(outcome => outcome.id), interference: interference.map(outcome => outcome.id),
        direction: supporting.length && interference.length ? 'mixed' : supporting.length ? 'favorable' : interference.length ? 'unfavorable' : 'unconfirmed',
        parentScopeId: scope.parentScopeId, publicationPeriod: scope.publicationPeriod,
        actualAchievement: 'unconfirmed' }
    })
  }
  const semanticUnits = assembly.semanticUnits.filter(unit => unit.status === 'ready' && unit.meaningRef.producer !== 'canonical'
    && unit.topic !== 'health')
  const factIndex = judgment.diagnostics.facts.filter(fact => fact.canonicalPointer.startsWith('/chart/')
    || /^\/(greatLuck|yearlyLuck|monthlyLuck)\//u.test(fact.canonicalPointer))
    .map(({ id, canonicalPointer, assessment, evidenceIds }) => ({ id, canonicalPointer, assessment, evidenceIds }))
  const evidence = {
    version: 'filune-hybrid-evidence-2', locale, referenceTime: canonical.context.referenceTime,
    reviewOnly: false as boolean,
    versions: { calculation: canonical.context.calculationVersion, engine: 'hybrid-judgment-2',
      authority: ['A_rev179', 'C_rev215', 'D_rev152', '25-7_rev16'] },
    chart: canonical.chart, gender, confirmedCustomerContext: assembly.customerReadingContext, confirmedCustomerGoals: goals,
    polarity: polarity(canonical.chart, gender, scopes.find(scope => scope.scope === 'natal')),
    natalJudgments: { pattern: judgmentReceipt(judgment.natal.pattern), calendarPattern: scopes.find(scope => scope.scope === 'natal')?.patternContext.branchPattern,
      hiddenStemAuthority: judgment.diagnostics.hiddenStemAuthority,
      yongShen: judgment.natal.yongShen.map(judgmentReceipt),
      sangShen: judgment.natal.sangShen.map(judgmentReceipt), byeong: judgment.natal.byeong.judgments.map(judgmentReceipt),
      guEung: judgment.natal.guEung.roleStates },
    primaryKinship: primaryKinship(gender),
    natalHiddenKinship: natal?.occurrences.flatMap(occurrence => {
      if (!occurrence.hiddenStemRole) return []
      const referents = readingKinship(occurrence.canonicalTenGod, gender)
      return referents.length ? [{ occurrenceId: occurrence.id, position: occurrence.position, stem: occurrence.stem,
        hiddenRole: occurrence.hiddenStemRole, tenGod: occurrence.canonicalTenGod, referents }] : []
    }),
    personality: { natal, refinement: refinePersonality(natal, scopes), current: personality && 'natal' in personality ? {
      facts: personality.currentFacts, temporaryFacts: personality.temporaryFacts, modifiers: personality.structuralRoleModifiers,
    } : undefined },
    scopes: scopes.map(scope => {
      const parent = scopes.find(item => item.id === scope.parentScopeId) ?? scopes.find(item => item.scope === 'natal')
      const routes = scope.structuralInterpretation.branchEarning
      const priorRoutes = parent?.structuralInterpretation.branchEarning ?? []
      const addedRoutes = routes.filter(route => !priorRoutes.some(prior =>
        prior.sourceId === route.sourceId && prior.targetId === route.targetId))
      return { ...scope,
      periodIntent: scope.periodIntent && { ...scope.periodIntent,
        candidateId: `intent:${scope.id}`,
        relatedOutcomeRefs: outcomes.filter(outcome => outcome.scopeId === scope.id && outcome.certainty !== 'deferred'
          && (outcome.domain === 'money' || outcome.domain === 'work'))
          .map(outcome => outcome.id),
        goalSpecificVerdict: 'unconfirmed_without_matching_outcome',
        goalAssessments: scopedGoals(scope),
        scopeSupportPathIds: scope.actualFunctions.filter(item => item.structuralEffect?.currentlyEffective && item.direction === 'favorable').map(item => item.relationFactId),
        scopeInterferencePathIds: scope.actualFunctions.filter(item => item.structuralEffect?.currentlyEffective && item.direction === 'unfavorable').map(item => item.relationFactId),
        earningChange: parent && (routes.length || priorRoutes.length) ? {
          comparisonScopeId: parent.id,
          addedRefs: addedRoutes.flatMap(path => path.relationIds.map(ref => `flow:${scope.id}:${ref}`)),
          continuingRefs: routes.filter(path => !addedRoutes.includes(path))
            .flatMap(path => path.relationIds.map(ref => `flow:${scope.id}:${ref}`)),
          interferenceRefs: [...new Set(routes.flatMap(path => path.interferenceRefs))],
        } : undefined,
        activityRefs: scope.branchFlow.edges.filter(edge => edge.confirmed
          && (edge.sourceId === scope.periodIntent?.branchId || edge.targetId === scope.periodIntent?.branchId)).map(edge => edge.id),
        movementRefs: scope.branchRelationEffects.filter(effect => effect.clashBasis).map(effect => effect.relationId),
        palaceContextIds: scope.palace.filter(palace => palace.effects.some(effect =>
          effect.participants.includes(scope.periodIntent?.branchId ?? ''))).map(palace => palace.id),
      } }
    }), outcomes, wealthAttribution, eventTiming: eventTiming?.facts ?? [], semanticUnits, factIndex,
    approvedMeanings: assembly.structuralExplanationUnits,
    limits: ['An unconfirmed branch route does not establish arrival. Even confirmed arrival does not establish strength.',
      'Period intent candidates are distinct from customer facts and outcomes.',
      'Kinship uses the existing relationship mapping and primary-03:L19-L28,L116 for male child significators. It does not establish family status.',
      'Only publicationPeriod permits a dated claim. Never extrapolate an unevaluated period.'],
  }
  return { ...evidence, interpretationKnowledge: interpretationKnowledge(evidence) }
}

export type ReadingEvidence = ReturnType<typeof buildReadingEvidence>
