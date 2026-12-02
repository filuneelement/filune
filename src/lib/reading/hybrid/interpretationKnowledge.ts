import type { buildNatalPersonality } from '../../personality'
import type { scopeEvidence } from './evidence'
import { personalityPassageRefs, sourcePassages } from './sourcePassages'
import { TEN_GOD_TO_PERSONALITY_ID } from '../../personality/types'

const familySource = 'primary-03:L19-L28,L116'
const skilledSource = 'primary-07:L1562-L1565'

/** Source-grounded interpretation records. These provide context for cited judgments. */
export function interpretationKnowledge(evidence: {
  personality: { natal?: ReturnType<typeof buildNatalPersonality> }
  scopes: readonly (ReturnType<typeof scopeEvidence> & {
    childhood?: boolean
    periodIntent?: { earningChange?: { addedRefs: readonly string[] } }
  })[]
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
    const activeStemFacts = scope.stemFacts.filter(fact => scope.actualFunctions.some(actual =>
      actual.relationFactId === fact.id && actual.structuralEffect?.currentlyEffective))
    const wealth = (god: string) => ['正財', '偏財'].includes(god)
    const peerDamage = activeStemFacts.filter(fact => fact.action === 'control' && fact.source.tenGod === '偏官'
      && !fact.target.dayMaster && fact.target.tenGod === '比肩'
      && scope.stemParticipants.some(stem => stem.id === fact.target.id && stem.currentFunction === 'reduced'))
    if (peerDamage.length) structure.push({
      id: `knowledge:peer-support-limits:${scope.id}`, scopeId: scope.id, basisIds: peerDamage.map(fact => fact.id),
      subject: 'peer_support_limits', sources: ['primary-07:L548-L549', familySource],
      meaning: 'Where pressure actually weakens the peer function, help from friends, siblings or colleagues may be harder to draw on under demanding conditions. Use the relationship context and distinguish this limit from independent ability and any other functioning support. Leave the number of close people and actual relationship events open.',
    })
    if (scope.scope === 'natal' && scope.patternContext.branchPattern === '偏官'
      && ['year', 'month', 'day', 'time'].every(position => scope.stemParticipants.some(stem => stem.position === position))
      && !scope.stemParticipants.some(stem => wealth(stem.tenGod))) structure.push({
      id: `knowledge:no-stem-wealth-feed:${scope.id}`, scopeId: scope.id, basisIds: [scope.id],
      subject: 'absence_of_stem_wealth_feed', sources: ['primary-07:L548-L551'],
      meaning: 'The natal stems have no exposed wealth function to feed the killing pressure. That removes one possible source of added burdens, while the natal pressure itself, any branch wealth and later actual wealth feeds are separate. This absence alone gives no conclusion about earnings.',
    })
    const branchEarning = scope.structuralInterpretation?.branchEarning ?? []
    if (branchEarning.length) {
      const methods = [...new Set(branchEarning.map(path => path.skill === '傷官'
        ? 'improving an existing method or adapting an idea into a service people would pay for'
        : 'selling work produced through a practiced technique or craft'))]
      const interference = [...new Set(branchEarning.flatMap(path => path.interferenceRefs))]
      structure.push({
        id: `knowledge:branch-earning:${scope.id}`, scopeId: scope.id,
        basisIds: [...new Set([...branchEarning.flatMap(path => path.relationIds.map(ref => `flow:${scope.id}:${ref}`)), ...interference])],
        subject: 'branch_earning_opportunity', sources: ['primary-07:L940-L941', 'primary-07:L948-L949', 'primary-07:L2128-L2129'],
        meaning: `Confirmed productive work feeds an earning opportunity: ${methods.join('; ')}. ${interference.length
          ? 'When the confirmed interference is from peers, overlapping claims on work, buyers or proceeds can narrow what the reader can actually use. It may also describe spreading effort or resources too far in pursuing the opportunity. Keep the earning route and the specific interference together; an identifiable person taking money, a loss and retention each need their own evidence. '
          : ''}An opportunity by itself leaves actual pay, retention, losses and who receives the benefit open.`,
      })
    }
    const period = scope.periodIntent
    const activity = period?.candidates.find(candidate => candidate.sourceId === 'primary-07:L946-L949')
    if (activity) {
      const motion = scope.branchRelationEffects.filter(effect => effect.clashBasis && effect.participants.includes(period?.branchId ?? ''))
      const interference = branchEarning.filter(path => path.targetId === period?.branchId)
        .flatMap(path => path.interferenceRefs)
      structure.push({
        id: `knowledge:earning-activity:${scope.id}`, scopeId: scope.id,
        basisIds: [...new Set([...(activity.evidenceIds ?? []), ...motion.map(effect => effect.relationId), ...interference])],
        subject: 'period_earning_activity', sources: [activity.sourceId, 'primary-07:L107-L108'],
        meaning: `${period?.earningChange?.addedRefs.length
          ? 'This period introduces a new route for using a skill economically.'
          : 'This period draws on an established economic use of a skill.'} Looking for a paid assignment, changing the work on offer or reaching new buyers are possible aims. ${motion.length
          ? 'A clash involving the incoming branch also makes a change of setting or way of working plausible. '
          : ''}${interference.length ? 'The earning route has a competing demand or obstacle in the same period, so access to the opportunity and the ability to keep its benefit can diverge. ' : ''}The evidence leaves the customer’s actual goal and its result open.`,
      })
    }
    const officerAttacks = scope.damagePaths.filter(path => path.damagedFunction === 'officer'
      && ['active', 'weakened'].includes(path.state))
    if (officerAttacks.length) structure.push({
      id: `knowledge:officer-work-friction:${scope.id}`, scopeId: scope.id,
      basisIds: [...new Set(officerAttacks.flatMap(path => path.relationRefs))],
      subject: 'officer_work_friction', sources: ['primary-07:L942-L945'],
      meaning: 'Where productive independence actively damages the officer function, strong work can coexist with weaker occupational continuity, friction with the organization and difficulty keeping a position or receiving formal recognition. Repeated tension can make changing roles or workplaces more plausible. Explain which part of the difficulty is reduced by any operating protection and what remains. These are occupational tendencies; a change of job, loss of position or anyone’s conduct needs its own evidence.',
    })
    for (const [index, path] of scope.branchDamage.paths.entries()) {
      const basisId = `branch-effect:${scope.id}:${index}`
      if (path.damagedFunction === 'branch_resource' && ['active', 'weakened'].includes(path.state)) structure.push({
        id: `knowledge:branch-learning:${scope.id}:${index}`, scopeId: scope.id, basisIds: [basisId],
        subject: 'learning_support_under_pressure', sources: ['primary-07:L1073-L1074', 'primary-07:L1966-L1966'],
        meaning: 'Damage to available guidance or learning support can make it harder to sustain time for study, follow a course of instruction or rely on a stable learning environment. Practical ability can develop independently. Where a protective path works, explain what support remains accessible and which demands still interrupt it. In early luck, apply this to the school-age window without assuming academic history.',
      })
      if (path.damagedFunction === 'branch_killing_pressure' && ['active', 'weakened'].includes(path.state)) structure.push({
        id: `knowledge:branch-pressure-response:${scope.id}:${index}`, scopeId: scope.id, basisIds: [basisId],
        subject: 'branch_pressure_response', sources: [skilledSource, 'master-17:CL-P01'],
        meaning: 'An operating check on pressure can make difficult duties more manageable. If the acting function is productive skill, describe working through the difficult task with a practiced method. If peers provide the check, tie relief to that actual contribution. Read the verified root and capacity, any wealth feeding the burden, and the residual demand independently. A partially formed branch connection does not establish full relief.',
      })
      const protector = scope.palace.find(palace => palace.id === path.protection?.entityId)
      if (!protector) continue
      const domain = protector.position === 'time' ? 'children' : protector.position === 'day' ? 'partnership' : 'parents'
      structure.push({
        id: `knowledge:palace-protective-role:${scope.id}:${index}`, scopeId: scope.id,
        basisIds: [`branch-effect:${scope.id}:${index}`],
        subject: 'palace_protective_role', sources: [familySource, 'primary-07:L474-L475'],
        meaning: `This palace provides the protection recorded in the cited branch path. In the ${domain} domain this can describe the benefit of support where family context fits. Discuss the palace condition, its protective role and the state of separate significators independently. Preserve any damage or tension to that palace and leave actual family membership and actions open.`,
      })
    }
    const branchWealthFeeds = scope.branchFlow.edges.filter(edge => edge.confirmed
      && scope.branchContexts.some(item => item.id === edge.sourceId && ['正財', '偏財'].includes(item.tenGod ?? ''))
      && scope.branchContexts.some(item => item.id === edge.targetId && item.tenGod === '偏官'))
    const stemWealthFeeds = activeStemFacts.filter(fact => fact.action === 'generate'
      && wealth(fact.source.tenGod) && fact.target.tenGod === '偏官')
    const wealthFeedIds = [...stemWealthFeeds.map(fact => fact.id),
      ...branchWealthFeeds.map(edge => `flow:${scope.id}:${edge.id}`)]
    if (scope.childhood && wealthFeedIds.length) structure.push({
      id: `knowledge:childhood-wealth-pressure:${scope.id}`, scopeId: scope.id, basisIds: wealthFeedIds,
      subject: 'childhood_wealth_pressure', sources: ['primary-07:L473-L477', 'primary-07:L551-L554', familySource],
      meaning: 'For the school-age portion, growing demands tied to household resources can put pressure on study time, continuity or access to guidance. Where the feeding wealth is supported as a paternal significator, dependable paternal or financial support can be harder to draw on. Read parent palaces and significators separately. Preserve any operating resource protection or peer check, and describe remaining pressure without inferring school history or a parent’s conduct.',
    })
    if (wealthFeedIds.length) structure.push({
      id: `knowledge:branch-wealth-pressure:${scope.id}`, scopeId: scope.id,
      basisIds: wealthFeedIds,
      subject: 'wealth_and_work', sources: ['primary-07:L469-L472', 'master-17:CL-M01'],
      meaning: 'When the confirmed wealth route supplies pressure, pursuing income or managing resources can bring harder assignments, heavier responsibilities or more difficulty keeping up with work. Explain which actual checks reduce the pressure and what remains. Keep the earning route, realized acquisition and retaining resources distinct. In childhood use age-appropriate contexts.',
    })
    if (scope.scope === 'greatLuck') {
      const stemSkill = activeStemFacts.filter(fact => fact.action === 'control' && fact.source.scope === scope.scope
        && fact.source.tenGod === '食神' && fact.target.tenGod === '偏官')
      const branchSkill = (scope.branchDamage.mainActions ?? []).filter(edge => edge.confirmed
        && edge.source.scope === scope.scope && edge.source.god === '食神' && edge.target.god === '偏官')
      if (stemSkill.length || branchSkill.length) structure.push({
        id: `knowledge:incoming-skill-checks-pressure:${scope.id}`, scopeId: scope.id,
        basisIds: [...stemSkill.map(fact => fact.id), ...branchSkill.flatMap(edge =>
          [`control:${scope.id}:${edge.id}`, ...edge.evidenceRefs])],
        subject: 'incoming_skill_checks_pressure', sources: ['primary-07:L544-L547', 'primary-07:L479-L480', 'master-06:PP-502'],
        meaning: 'A newly operating skill checks a source of pressure. Explain the improvement as being more able to tackle difficult tasks through practiced work. Where a complete formation supports this route, distinguish that added support from the natal partial connection and separately evaluated capacity. Describe stem and branch checks separately and retain any independent wealth feed or pressure that still operates.',
      })
      const resourceFormation = scope.formationFacts.filter(formation => formation.kind === 'three'
        && scope.structuralInterpretation.formationFunctions.some(item => item.formationId === formation.id
          && item.originalTenGod === '偏官' && ['印綬', '偏印'].includes(item.reinforcedTenGod))
        && scope.stemParticipants.some(stem => ['印綬', '偏印'].includes(stem.tenGod)
          && stem.currentFunction === 'strengthened'
          && scope.rootStates.some(root => root.entityId === stem.id && root.formationIds.includes(formation.id))))
      if (resourceFormation.length) structure.push({
        id: `knowledge:formed-resource-support:${scope.id}`, scopeId: scope.id,
        basisIds: resourceFormation.map(formation => formation.id),
        subject: 'formed_resource_support', sources: ['primary-07:L476-L481', 'authority-A:OP-Z03,OP-Z05'],
        meaning: 'The completed branch formation reinforces an operating resource through its roots. Explain how preparation, learning, qualifications or organizing documents and reviewing agreement terms can become easier. Keep the original pressure function and any independent residual burden. This supports a practical tendency; a qualification, contract event or completed result needs separate evidence.',
      })
    }
    const peerChecks = (scope.branchDamage.mainActions ?? []).filter(edge => edge.confirmed
      && branchWealthFeeds.some(feed => feed.sourceId === edge.target.id)
      && scope.branchContexts.some(item => item.id === edge.source.id && ['比肩', '劫財'].includes(item.tenGod ?? '')))
    if (peerChecks.length) structure.push({
      id: `knowledge:peer-checks-wealth-pressure:${scope.id}`, scopeId: scope.id,
      basisIds: [
        ...peerChecks.map(edge => `control:${scope.id}:${edge.id}`),
        ...branchWealthFeeds.filter(feed => peerChecks.some(edge => edge.target.id === feed.sourceId))
          .map(edge => `flow:${scope.id}:${edge.id}`),
      ],
      subject: 'peer_checks_wealth_pressure', sources: ['primary-07:L551-L554', 'master-17:CL-M01'],
      meaning: 'A peer checks the same wealth function that helps feed a demand. This can describe help with the pressure created by a financial aim, or with pressure associated with paternal support if that significator and the family context also fit. Explain both the help and any continuing wealth feed. Loss, money changing hands and the involvement of a particular relative or colleague need separate evidence.',
    })
    const officerDamage = scope.branchDamage.paths.filter(path => path.damagedFunction === 'branch_officer'
      && (path.state === 'active' || path.state === 'weakened'))
    if (officerDamage.length) structure.push({
      id: `knowledge:branch-officer-work:${scope.id}`, scopeId: scope.id,
      basisIds: [scope.id, ...officerDamage.flatMap(path => path.relationRefs)],
      subject: 'branch_officer_work_constraints', sources: ['primary-07:L2334-L2337'],
      meaning: 'Explain the evaluated weakening of the officer function as pressure around responsibilities, formal standing or working within rules. Preserve independent support and mitigation. Use an actual job, position or event only when confirmed customer context supplies it.',
    })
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
    if (burdenPaths.length) structure.push({
      id: `knowledge:domain-capacity:${scope.id}`, scopeId: scope.id, basisIds: [scope.id, ...burdenPaths.map(path => path.pathRef)],
      subject: 'capacity_by_demand', sources: ['primary-01:L290-L291', 'master-04:R-031,R-032,R-034,R-035,R-036,R-038'],
      meaning: 'Use the relative roots and active paths to describe support, strain from output and competing demands. An unresolved overall capacity leaves these individual effects available. Carrying a demand, reducing its effect and removing its source describe different results.' })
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
        item.relationFactId === fact.id && item.structuralEffect?.currentlyEffective)
      && !scope.structuralInterpretation.earningEnvironment.some(path => path.relationId === fact.id))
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
      const incomingControl = activeStemFacts.filter(fact => fact.action === 'control' && fact.target.id === stem.id)
      const damaged = scope.damagePaths.some(path => path.targetEntityId === stem.id && ['active', 'weakened'].includes(path.state))
        || stem.currentFunction === 'reduced' && incomingControl.length > 0
      structure.push({ id: `knowledge:kinship-function:${scope.id}:${stem.id}`, scopeId: scope.id,
        basisIds: [scope.id, ...constructive.flatMap(role => role.pathRefs), ...harm.flatMap(path => path.relationRefs),
          ...incomingControl.map(fact => fact.id)],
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
    const resourceMediation = scope.stemFacts.filter(fact => fact.action === 'generate'
      && fact.source.tenGod === '偏官' && ['印綬', '偏印'].includes(fact.target.tenGod)
      && scope.actualFunctions.some(item => item.relationFactId === fact.id && item.structuralEffect?.currentlyEffective))
    if (resourceMediation.length) structure.push({
      id: `knowledge:pressure-learning:${scope.id}`, scopeId: scope.id,
      basisIds: resourceMediation.map(fact => fact.id),
      subject: 'pressure_through_learning', sources: ['primary-07:L473-L475', 'master-17:CL-P01', 'PA-202'],
      meaning: 'When pressure is channeled through an operating resource, studying a difficult subject, drawing on accumulated knowledge or getting guidance can turn a demanding assignment into expertise. A protected or rooted resource can make sustained learning and specialist responsibilities more viable. If protection is partial or the resource stops in a later window, explain what help remains and what becomes harder. Academic attainment and promotion require their own evidence.',
    })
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
      meaning: 'An operating path gives a way to turn work into something people can pay for. For practiced skill, explain delivering a technique or result already within reach. For adaptive skill, explain improving a method or applying an idea to a paid task. Keep both distinct where evidenced. Realized earnings, retention and sharing need separate grounds.',
    })
    const rootedBranchEarning = scope.structuralInterpretation?.rootedBranchEarning ?? []
    if (rootedBranchEarning.length) structure.push({
      id: `knowledge:rooted-branch-earning:${scope.id}`, scopeId: scope.id,
      basisIds: rootedBranchEarning.flatMap(path => path.relationIds.map(ref => `flow:${scope.id}:${ref}`)),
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
        const stoppedResourcePaths = event.stoppedPaths.filter(path => participants.some(stem =>
          stem.id === path.sourceId && ['印綬', '偏印'].includes(stem.tenGod)))
        if (stoppedResourcePaths.length) structure.push({
          id: `knowledge:resource-function-stop:${event.combinationId}`, scopeId: scope.id,
          basisIds: [event.combinationId, ...stoppedResourcePaths.map(path => path.relationId)],
          subject: 'learning_support_under_pressure', sources: ['primary-07:L477-L478', 'master-17:CL-P01'],
          meaning: 'Explain the service the resource previously provided and the specific route stopped by the effective combination. A stopped protective path can expose a role to interference, and a stopped support path can limit access to guidance or accumulated knowledge. Preserve any separately operating support and check the period record before describing exposed harm.',
        })
        if (participants.some(stem => ['正財', '偏財'].includes(stem.tenGod))) structure.push({
          id: `knowledge:resource-wealth-stop:${event.combinationId}`, scopeId: scope.id,
          basisIds: [event.combinationId], subject: 'economic_activity_delay',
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
      const stoppedKilling = event.stoppedPaths.filter(path => participants.some(stem =>
        stem.id === path.sourceId && stem.tenGod === '偏官'))
      if (stoppedKilling.length && event.formula !== 'HurtingOfficerCombinesKilling') structure.push({
        id: `knowledge:killing-functions-stopped:${event.combinationId}`, scopeId: scope.id,
        basisIds: [event.combinationId, ...stoppedKilling.map(path => path.relationId)],
        subject: 'killing_functions_stopped', sources: ['primary-07:L481-L481', 'authority-A:I-04c'],
        meaning: 'Explain which independent pressure functions the effective combination stops and which prior resource links also stop. A stopped control path changes exposure to pressure; when it was already protected, distinguish the formal stop from new relief. Keep independent branch pressure and unresolved overall direction.',
      })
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
  const decisionNotes = new Set(['branch_earning_opportunity', 'period_earning_activity', 'officer_work_friction',
    'palace_protective_role', 'earning_environment', 'economic_activity_delay', 'pressure_source_stopped'])
  return { personality, contextualSourceNotes: context, applied: [
    ...applied.filter(note => decisionNotes.has(note.subject)), ...applied.filter(note => !decisionNotes.has(note.subject)),
  ], personalitySources,
    sourcePassages: sourcePassages([...Object.values(personalitySources).flat(), ...primary]), passageLinks: links,
    periodMethod: { sources: ['primary-07:L107-L108', 'primary-07:L1205-L1210', 'primary-07:L1149-L1151', 'primary-07:L2196-L2202'],
      meaning: 'Separate the period’s possible aim or external circumstance from the supported result. Relate the aim to the actual natal and inherited paths, and distinguish help, resistance, scope change and residual pressure. An empty candidate list provides no specific goal.' } }
}
