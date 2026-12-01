import type { buildNatalPersonality } from '../../personality'
import type { scopeEvidence } from './evidence'
import { personalityPassageRefs, sourcePassages } from './sourcePassages'
import { TEN_GOD_TO_PERSONALITY_ID } from '../../personality/types'

const familySource = 'primary-03:L19-L28,L116'
const skilledSource = 'primary-07:L1562-L1565'

/** Source-grounded interpretation records. These provide context for cited judgments. */
export function interpretationKnowledge(evidence: {
  personality: { natal?: ReturnType<typeof buildNatalPersonality> }
  scopes: readonly (ReturnType<typeof scopeEvidence> & { childhood?: boolean })[]
}) {
  const natal = evidence.personality.natal
  const personality = (natal?.facts ?? []).filter(fact => fact.sourceType === 'day_stem' || fact.sourceType === 'day_pillar'
    || fact.sourceType === 'ten_god').map(fact => ({ id: fact.id, type: fact.sourceType,
    status: fact.status, sourceIds: fact.provenanceIds }))
  const context = natal?.dayPillar === '辛酉' ? [{
    id: 'knowledge:day-pillar:辛酉:context', subject: '辛酉',
    sources: ['personality-일주풀이:L4013-L4024', 'personality-일주풀이:L4031-L4036'],
    excerpts: [],
    meaning: 'The source connects outward discretion and a sharp public/private boundary to an inward standard of completion. The standard concerns whether the result captures one’s intention and can differ from outside measures of polish. In close relationships, the source describes valuing equality and the ability to alternate between mutual reliance and friendly competition. Treat these as contextual tendencies alongside the evaluated personality. Do not use them to infer a partner’s conduct or relationship events.',
  }] : []
  const applied = evidence.scopes.flatMap(scope => {
    const natalScope = evidence.scopes.find(item => item.scope === 'natal')
    const relationship = scope.scope === 'natal' ? scope.palace.flatMap(palace => {
      if (!palace.kinshipCandidates.length && palace.position !== 'day' && palace.position !== 'time') return []
      return [{ id: `knowledge:palace:${palace.id}`, scopeId: scope.id, basisIds: [`palace:${scope.id}:${palace.id}`, ...palace.relations],
        subject: 'kinship', sources: [familySource],
        meaning: 'Read the condition of the palace together with the operating state of the related significator. The day position is the partner palace and the time position is the child palace. A family referent is conditional on the customer’s situation. A talent or source of support may be the relevant meaning in another context.' }]
    }) : []
    const structure = []
    for (const path of scope.branchDamage.paths) {
      if (path.damagedFunction !== 'branch_resource' || !path.protection) continue
      const guard = scope.branchContexts.find(item => item.id === path.protection?.entityId)
      const resource = scope.palace.find(item => item.id === path.targetEntityId)
      if (!guard || !resource?.kinshipCandidates.includes('mother')) continue
      structure.push({ id: `knowledge:peer-resource-protection:${scope.id}:${path.sourceEntityId}`, scopeId: scope.id,
        basisIds: [scope.id, ...path.protection.relationRefs], subject: 'active_peer_resource_protection',
        sources: [familySource, 'primary-07:L1630-L1630', 'primary-07:L1966-L1966'],
        meaning: 'A verified peer path mitigates the wealth attack on the resource in this period. Relate it conditionally to preserved learning, guidance or maternal support. Describe the separate formation contribution and residual limits where recorded.' })
    }
    if (scope.scope === 'natal' && natalScope) {
      const mother = scope.palace.find(item => item.position === 'month' && item.kinshipCandidates.includes('mother'))
      const guard = mother && scope.palace.find(item => ['比肩', '劫財'].includes(item.tenGod ?? '')
        && evidence.scopes.some(period => period.scope !== 'natal' && period.branchDamage.paths.some(path =>
          path.damagedFunction === 'branch_resource' && path.targetEntityId === mother.id && path.protection?.entityId === item.id)))
      if (mother && guard) structure.push({
        id: `knowledge:conditional-peer-guard:${scope.id}`, scopeId: scope.id,
        basisIds: [scope.id, `palace:${scope.id}:${mother.id}`, `palace:${scope.id}:${guard.id}`],
        subject: 'conditional_natal_peer_resource_protection',
        sources: [familySource, 'primary-07:L1630-L1630', 'primary-07:L1966-L1966'],
        meaning: 'The natal structure provides a possible peer route to protect learning or guidance. Explain only as a capacity that needs a relevant incoming pressure and an operating guard. Use dated protection records for when it actually works, and keep real family conduct open.' })
    }
    const burdenPaths = scope.capacityBasis?.domains ?? []
    if (burdenPaths.some(path => path.domain !== 'output')) structure.push({
      id: `knowledge:domain-capacity:${scope.id}`, scopeId: scope.id, basisIds: [scope.id, ...burdenPaths.map(path => path.pathRef)],
      subject: 'capacity_by_demand', sources: ['master-04:R-031,R-032,R-034,R-035,R-036,R-038'],
      meaning: 'Use the relative root and active relations to describe the conditions for carrying each demand. Compare reinforcement, incoming feed and mitigation. Carrying responsibility, reducing a constraint and removing its source describe different effects.' })
    for (const item of scope.structuralInterpretation.formationFunctions ?? []) {
      if (item.functionalChange === 'resource_participates_in_peer_strength') structure.push({
        id: `knowledge:resource-formation:${item.formationId}:${item.entityId}`, scopeId: scope.id,
        basisIds: [scope.id, item.formationId], subject: 'resource_supports_peer_formation',
        sources: ['primary-05:L393-L394', 'primary-07:L1630-L1631', 'authority-A:OP-Z10'],
        meaning: 'The resource contributes to the peer formation. Read the available peer help and the original learning or resource function separately. Preserve independently operating paths and any recorded obstruction.'
      })
      if (item.functionalChange !== 'officer_participates_in_peer_strength') continue
      structure.push({ id: `knowledge:officer-formation:${item.formationId}:${item.entityId}`, scopeId: scope.id,
        basisIds: [scope.id, item.formationId], subject: 'officer_and_shared_standing',
        sources: ['primary-07:L1420-L1426', 'master-03:§37', 'authority-A:OP-Z10'],
        meaning: 'The officer participates in building peer strength while retaining its original sign. Read standing or recognition as something that may be shared. Preserve individually confirmed functions and assess the structural grade and actual recipients independently.' })
    }
    const adaptive = scope.stemFacts.filter(fact => fact.action === 'generate' && fact.source.tenGod === '傷官'
      && ['正財', '偏財'].includes(fact.target.tenGod) && scope.actualFunctions.some(item =>
        item.relationFactId === fact.id && item.structuralEffect?.currentlyEffective))
    if (adaptive.length) structure.push({ id: `knowledge:adaptive-wealth:${scope.id}`, scopeId: scope.id,
      basisIds: [scope.id, ...adaptive.map(fact => fact.id)], subject: 'adaptive_economic_skill',
      sources: ['personality-십성:L1493-L1493', 'master-02:BG-034'],
      meaning: 'Describe economic potential through adapting an idea or improving an existing method. Use root and functional evidence to qualify execution and results. A practiced research or craft route is a separate capacity.' })
    for (const stem of scope.stemParticipants ?? []) {
      if (!stem.kinshipCandidates?.length) continue
      const roles = scope.roleDecisions.filter(role => role.entityId === stem.id && ['operating', 'reduced', 'favorable'].includes(role.current?.currentFunction ?? ''))
      const constructive = roles.filter(role => ['YongShen', 'SangShen', 'GuEung'].includes(role.role))
      const harm = scope.damagePaths.filter(path => path.sourceEntityId === stem.id && ['active', 'weakened'].includes(path.state))
      if (!constructive.length && !harm.length) continue
      const grounded = stem.rootState === 'present' || stem.rootState === 'strengthened'
      const damaged = scope.damagePaths.some(path => path.targetEntityId === stem.id && ['active', 'weakened'].includes(path.state))
      structure.push({ id: `knowledge:kinship-function:${scope.id}:${stem.id}`, scopeId: scope.id,
        basisIds: [scope.id, ...constructive.flatMap(role => role.pathRefs), ...harm.flatMap(path => path.relationRefs)],
        subject: 'kinship_function_and_root', sources: [familySource, 'primary-07:L2032-L2036', 'primary-07:L2131-L2133'],
        participantId: stem.id, referents: stem.kinshipCandidates,
        meaning: constructive.length
          ? grounded && !damaged ? 'The constructive role has an available root and no recorded active damage in this scope. Where palace and family context agree, help can be easier to make use of.'
            : 'A constructive role remains, with limited support from the root or an established source of damage. Describe a limitation on benefiting from help only where the palace and family context fit.'
          : grounded ? 'The structurally adverse path has root backing. Keep the concrete function and the relative’s actual conduct separate.'
            : 'The structurally adverse path has limited root backing. Preserve any operating adverse effect while qualifying how persistently it can be expressed.' })
    }
    if (scope.childhood && (scope.stemParticipants?.some(stem => stem.scope === 'greatLuck' && ['印綬', '偏印'].includes(stem.tenGod))
      || scope.incomingHiddenKinship?.some(item => item.referents.includes('mother'))))
      structure.push({ id: `knowledge:childhood-resource:${scope.id}`, scopeId: scope.id, basisIds: [scope.id],
        subject: 'childhood_learning_environment', sources: [familySource, 'primary-07:L1073-L1074'],
        meaning: 'Compare this early period’s resources and their actual paths with the natal parents’ palaces. A hidden resource marks potential access to guidance; require an operating path before describing effective support. Separate formal guidance and receptive learning from independent research or selective learning. Use the evidence of the early period for the school-age portion.' })
    const officials = scope.structuralInterpretation?.officers ?? []
    if (officials.some(officer => officer.paths.some(path =>
      path.function === 'operating' || path.function === 'reduced' || path.block))) structure.push({
      id: `knowledge:officer:function:${scope.id}`, scopeId: scope.id, basisIds: [scope.id],
      subject: 'officer_and_killing_function', sources: ['primary-07:L99-L99'],
      meaning: 'Read officer and killing functions from their actual paths even when they are outside the central useful role. Use root and capacity evidence to qualify demands, and preserve evaluated protection, suppression and damage. The general source does not override mixed, repeated or necessary-controller judgments.',
    })
    if (scope.patternContext.branchPattern === '羊刃' && officials.some(officer => officer.tenGod === '偏官'
      && officer.paths.some(path => path.sourceId === officer.entityId && path.function === 'operating'
        && ['BLADE-01', 'BLADE-02'].includes(path.policyId ?? '')))) structure.push({
      id: `knowledge:necessary-killing:${scope.id}`, scopeId: scope.id, basisIds: [scope.id],
      subject: 'necessary_controller', sources: ['primary-07:L2378-L2378'],
      meaning: 'Where the engine has confirmed this controller, explain the useful regulation it provides and any remaining burden. Stopping it would not automatically be favorable.',
    })
    const nonCoreDamage = scope.damagePaths.filter(path => ['active', 'weakened'].includes(path.state)
      && !scope.roleDecisions.some(role => role.role === 'YongShen' && role.entityId === path.targetEntityId)
      && /output|food/u.test(path.damagedFunction))
    if (nonCoreDamage.length) structure.push({
      id: `knowledge:local-damage:${scope.id}`, scopeId: scope.id, basisIds: [scope.id, ...nonCoreDamage.flatMap(path => path.relationRefs)],
      subject: 'local_function_damage', sources: ['primary-07:L1670-L1670'],
      meaning: 'Damage to productive expression matters in the relevant area even when it is outside the main useful role. Read the specific actor and target and keep the composite grade separate.',
    })
    const earning = scope.structuralInterpretation?.earningEnvironment ?? []
    if (earning.length) structure.push({
      id: `knowledge:earning-environment:${scope.id}`, scopeId: scope.id, basisIds: earning.map(path => path.relationId),
      subject: 'earning_environment', sources: [skilledSource, 'master-17:CL-M01', 'operator-approved:reading-standard:5.1,10'],
      meaning: 'An operating path from practiced skill to wealth provides an environment for earning through work the reader knows how to do. Describe that opening even if no separate acquisition outcome exists. Keep realized earnings, retention and sharing separate, and preserve any simultaneous work pressure.',
    })
    const rootedBranchEarning = scope.structuralInterpretation?.rootedBranchEarning ?? []
    if (rootedBranchEarning.length) structure.push({
      id: `knowledge:rooted-branch-earning:${scope.id}`, scopeId: scope.id,
      basisIds: [scope.id, ...rootedBranchEarning.flatMap(path => [...path.relationIds, ...path.rootIds])],
      subject: 'rooted_earning_environment', sources: ['primary-07:L2128-L2129', 'primary-07:L2185-L2188', 'master-02:BG-034'],
      meaning: 'An evaluated branch route from applied skill to rooted wealth supports the conditions for earning through economic activity or pursuing a concrete goal, even if another stem route stops. Keep any active wealth damage or feed into pressure, and require separate evidence for realized income, retention and recipients.',
    })
    const unrootedFallback = scope.roleDecisions.filter(role => role.role === 'YongShen'
      && role.pathRefs.includes('master-02:BG-022,BG-031,BG-034') && role.current?.currentFunction === 'reduced'
      && scope.rootStates.some(root => root.entityId === role.entityId && root.state === 'absent'))
    if (unrootedFallback.length) structure.push({
      id: `knowledge:unrooted-wealth:${scope.id}`, scopeId: scope.id,
      basisIds: [scope.id, ...unrootedFallback.flatMap(role => role.current?.pathRefs ?? [])],
      subject: 'unrooted_wealth', sources: ['primary-07:L2032-L2036', 'primary-07:L2128-L2129', 'master-02:BG-034'],
      meaning: 'An operative output path can support skill and motivation to create a result while the lack of roots limits the conditions for obtaining it. Keep the ability, the opportunity and the realized result separate.',
    })
    for (const event of scope.structuralInterpretation?.stoppedCombinations ?? []) {
      const participants = scope.stemParticipants.filter(stem => event.participants.includes(stem.id))
      if (scope.scope === 'natal' && participants.some(stem => ['比肩', '劫財'].includes(stem.tenGod))
        && participants.some(stem => ['正財', '偏財'].includes(stem.tenGod) && stem.kinshipCandidates?.includes('father'))) structure.push({
        id: `knowledge:stopped-father-wealth:${event.combinationId}`, scopeId: scope.id,
        basisIds: [scope.id, event.combinationId], subject: 'stopped_father_wealth_function',
        sources: [familySource, 'primary-07:L1331-L1345'],
        meaning: 'The stopped wealth route limits independent wealth use and can qualify access to paternal support where the family context agrees. Preserve the original traits and roots. Actual losses, attribution and a relative’s actions require separate evidence.' })
      if (participants.some(stem => ['印綬', '偏印'].includes(stem.tenGod))) {
        if (participants.some(stem => ['正財', '偏財'].includes(stem.tenGod))) structure.push({
          id: `knowledge:resource-wealth-stop:${event.combinationId}`, scopeId: scope.id,
          basisIds: [scope.id, event.combinationId], subject: 'economic_activity_delay',
          sources: ['primary-07:L2149-L2149', 'primary-07:L2280-L2281', 'primary-07:L2322-L2323', 'primary-07:L3130-L3130'],
          meaning: 'An active resource–wealth stop can describe a condition, document, agreement or decision that delays an economic activity or a planned result. Keep those examples conditional. A restriction on this route establishes neither financial loss nor proceeds going to someone else.',
        })
        const endedFeed = event.stoppedPaths.filter(path => path.action === 'generate'
          && participants.some(stem => stem.id === path.sourceId && ['正財', '偏財'].includes(stem.tenGod))
          && natalScope?.stemFacts.some(fact => fact.action === 'generate' && fact.source.id === path.sourceId
            && fact.target.id === path.targetId && fact.target.tenGod === '偏官' && natalScope.damagePaths.some(damage =>
              damage.state === 'active' && damage.relationRefs.includes(fact.id))))
        if (endedFeed.length) structure.push({
          id: `knowledge:combination-feed-stop:${event.combinationId}`, scopeId: scope.id,
          basisIds: [event.combinationId, ...endedFeed.map(path => path.relationId)],
          subject: 'pressure_source_stopped', sources: ['primary-07:L993-L997'],
          meaning: 'The effective stop cuts an established wealth feed that previously sustained pressure. Explain the cause that was removed and which independent functions are now restricted. Separate other still-operating feeds and retained supports. This change alone does not establish an earnings or learning outcome.',
        })
      }
      if (event.formula !== 'HurtingOfficerCombinesKilling') continue
      const endedPressure = event.stoppedPaths.filter(path => natalScope?.damagePaths.some(damage =>
        damage.state === 'active' && damage.sourceEntityId === path.sourceId && damage.targetEntityId === path.targetId
        && path.action === 'control'))
      structure.push({
        id: `knowledge:combination-relief:${event.combinationId}`, scopeId: scope.id,
        basisIds: [event.combinationId, ...endedPressure.map(path => path.relationId)],
        priorScopeId: natalScope?.id,
        priorDamageRefs: natalScope?.damagePaths.filter(damage => endedPressure.some(path =>
          damage.sourceEntityId === path.sourceId && damage.targetEntityId === path.targetId
          && damage.state === 'active')).flatMap(damage => damage.relationRefs),
        subject: 'work_and_responsibility', sources: ['primary-07:L3188-L3188'],
        meaning: endedPressure.length
          ? 'The effective combination already accomplished a response: using ingenuity to address the source of the established pressure. Explain the stopped incoming feed and the pressure it previously sustained when both are recorded. Independent functions stopped afterward are a separate fact. Do not infer lost talent, complete protection in every area, awarded credit or an overall grade.'
          : 'The active combination supports describing an adaptive way to handle a demanding task. Separate the independent routes that stop afterward from the response itself. The mechanism gives no basis for assuming a prior pressure event, a completed external result or its recipient.',
      })
    }
    if (scope.scope === 'natal' && scope.capacityBasis?.dayRoot) structure.push({
      id: `knowledge:root:${scope.id}`, scopeId: scope.id, basisIds: [scope.id],
      subject: 'capacity', sources: ['primary-01:L176-L180', 'master-04:R-031,R-032,R-034'],
      meaning: 'The sources separate having roots from how much pressure can actually be carried. Describe concrete support for handling demands when the capacity evidence supports it, and leave final adequacy open if unadjudicated.',
    })
    const mitigated = scope.branchRelationEffects.filter(effect => effect.effect === 'mitigated'
      && scope.branchFacts.some(fact => fact.id === effect.relationId && fact.kind === 'clash'))
    if (mitigated.length) structure.push({
      id: `knowledge:mitigated-clash:${scope.id}`, scopeId: scope.id, basisIds: mitigated.map(effect => effect.relationId),
      subject: 'change_and_protection', sources: ['primary-04:L92-L94', 'primary-06:L265-L266', 'master-03:OP-Z10,OP-Z11'],
      meaning: 'A verified protective configuration can lessen the burden associated with changes in the affected setting. Keep the change, the mitigating relationship and remaining strain distinct. An incomplete or formal combination does not establish protection by itself.',
    })
    if (scope.patternContext.branchPattern === '偏印'
      && scope.patternContext.effectiveManifestedYongShen.some(role => role.tenGod === '食神')) structure.push({
      id: `knowledge:resource-output:${scope.id}`, scopeId: scope.id, basisIds: [scope.id],
      subject: 'learning_and_application', sources: ['primary-02:L42'],
      meaning: 'The source distinguishes a resource-centered arrangement with visible productive expression from a food-centered arrangement disrupted by resource. Explain how learning or prior preparation can become useful in practice where the evaluated expression operates. The pattern alone provides no career or financial result.',
    })
    return [...relationship, ...structure, ...scope.pressureResolution.map(path => ({
      id: `knowledge:response:${path.pressurePathId}`, scopeId: scope.id,
      basisIds: [path.pressurePathId, scope.id, ...path.evidenceIds], subject: 'work_and_responsibility',
      sources: path.mechanism === 'own_practiced_skill' ? [skilledSource, ...(scope.patternContext.branchPattern === '偏印'
        || scope.patternContext.branchPattern === '印綬' ? ['primary-05:L357-L358'] : [])]
        : ['master-17:CL-P01', ...path.evidenceIds.filter(id => /^PA-\d+$/u.test(id))],
      meaning: path.mechanism === 'own_practiced_skill'
        ? 'Practiced skill or craft can help meet demanding responsibilities. Explain what the person can do, such as applying a method they know well, and preserve the recorded residual pressure. Recognition and credit require separate evidence.'
        : path.mechanism === 'own_adaptive_skill'
          ? 'Adaptation and ingenuity describe the response to pressure. Preserve the remaining demand and cite a separate result before assigning credit.'
          : 'Knowledge, experience or guidance can mediate pressure. An actual person’s involvement and the recipient of credit require separate evidence.',
    })), ...scope.damagePaths.flatMap(path => {
      const wealthFeed = scope.stemFacts.find(fact => path.relationRefs.includes(fact.id) && fact.action === 'generate'
        && ['正財', '偏財'].includes(fact.source.tenGod) && fact.target.id === path.sourceEntityId && fact.target.tenGod === '偏官')
      if (!wealthFeed || !['active', 'weakened'].includes(path.state)) return []
      return [{ id: `knowledge:wealth-feed:${wealthFeed.id}`, scopeId: scope.id, basisIds: path.relationRefs,
        subject: 'wealth_and_work', sources: [skilledSource],
        meaning: 'Pursuing an economic target can increase the work, obligations or pressure attached to it. Explain the burden of pursuing the goal separately from earning and retaining money. This path supplies no financial result or recipient by itself.' }]
    })]
  })
  const periodGods = evidence.scopes.flatMap(scope => (scope.periodIntent?.generalCandidates ?? [])
    .map(candidate => TEN_GOD_TO_PERSONALITY_ID[candidate.tenGod]))
  const personalitySources = personalityPassageRefs(natal?.dayStem ?? '', natal?.dayPillar ?? '',
    [...(natal?.occurrences.map(occurrence => occurrence.tenGod) ?? []), ...periodGods])
  const primary = new Set<string>()
  const links = applied.map(note => {
    const refs = note.sources.flatMap(id => id === 'primary-03:L19-L28,L116' ? ['primary-03:L19-L19', 'primary-03:L116-L116']
      : id === 'primary-04:L92-L94' ? ['primary-04:L84-L84']
      : id === 'primary-01:L176-L180' ? ['primary-01:L176-L176']
      : id === 'primary-02:L42' ? ['primary-02:L42-L42']
      : id === skilledSource ? [note.subject === 'wealth_and_work' ? 'primary-07:L1564-L1564' : 'primary-07:L1562-L1562']
      : sourcePassages([id]).length ? [id] : [])
    refs.forEach(ref => primary.add(ref))
    return { interpretationId: note.id, passageIds: refs }
  }).filter(link => link.passageIds.length)
  if (evidence.scopes.some(scope => scope.periodIntent)) primary.add('primary-07:L107-L108')
  return { personality, contextualSourceNotes: context, applied, personalitySources,
    sourcePassages: sourcePassages([...Object.values(personalitySources).flat(), ...primary]), passageLinks: links,
    periodMethod: { sources: ['primary-07:L107-L108', 'primary-07:L1205-L1210', 'primary-07:L1149-L1151', 'primary-07:L2196-L2202'],
      meaning: 'Separate the period’s possible aim or external circumstance from the supported result. Relate the aim to the actual natal and inherited paths, and distinguish help, resistance, scope change and residual pressure. An empty candidate list provides no specific goal.' } }
}
