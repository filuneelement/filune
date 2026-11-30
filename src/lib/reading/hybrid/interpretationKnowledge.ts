import type { buildNatalPersonality } from '../../personality'
import type { scopeEvidence } from './evidence'
import { personalityPassageRefs, sourcePassages } from './sourcePassages'
import { TEN_GOD_TO_PERSONALITY_ID } from '../../personality/types'

const familySource = 'primary-03:L19-L28,L116'
const skilledSource = 'primary-07:L1562-L1565'

/** Source-grounded interpretation records. These provide context for cited judgments. */
export function interpretationKnowledge(evidence: {
  personality: { natal?: ReturnType<typeof buildNatalPersonality> }
  scopes: readonly ReturnType<typeof scopeEvidence>[]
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
    for (const event of scope.structuralInterpretation?.stoppedCombinations ?? []) {
      const participants = scope.stemParticipants.filter(stem => event.participants.includes(stem.id))
      if (participants.some(stem => ['印綬', '偏印'].includes(stem.tenGod))) {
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
      if (!endedPressure.length) continue
      structure.push({
        id: `knowledge:combination-relief:${event.combinationId}`, scopeId: scope.id,
        basisIds: [event.combinationId, ...endedPressure.map(path => path.relationId)],
        priorScopeId: natalScope?.id,
        priorDamageRefs: natalScope?.damagePaths.filter(damage => endedPressure.some(path =>
          damage.sourceEntityId === path.sourceId && damage.targetEntityId === path.targetId
          && damage.state === 'active')).flatMap(damage => damage.relationRefs),
        subject: 'work_and_responsibility', sources: ['primary-07:L3188-L3188'],
        meaning: 'The effective combination already accomplished a response: using ingenuity to address the source of the established pressure. Explain the stopped incoming feed and the pressure it previously sustained when both are recorded. Independent functions stopped afterward are a separate fact. Do not infer lost talent, complete protection in every area, awarded credit or an overall grade.',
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
      : ['primary-05:L357-L358', 'primary-06:L265-L266', 'primary-07:L3188-L3188', 'primary-07:L1670-L1670',
        'primary-07:L99-L99', 'primary-07:L2378-L2378'].includes(id) ? [id] : [])
    refs.forEach(ref => primary.add(ref))
    return { interpretationId: note.id, passageIds: refs }
  }).filter(link => link.passageIds.length)
  if (evidence.scopes.some(scope => scope.periodIntent)) primary.add('primary-07:L107-L108')
  return { personality, contextualSourceNotes: context, applied, personalitySources,
    sourcePassages: sourcePassages([...Object.values(personalitySources).flat(), ...primary]), passageLinks: links,
    periodMethod: { sources: ['primary-07:L107-L108', 'primary-07:L1205-L1210', 'primary-07:L1149-L1151', 'primary-07:L2196-L2202'],
      meaning: 'Separate the period’s possible aim or external circumstance from the supported result. Relate the aim to the actual natal and inherited paths, and distinguish help, resistance, scope change and residual pressure. An empty candidate list provides no specific goal.' } }
}
