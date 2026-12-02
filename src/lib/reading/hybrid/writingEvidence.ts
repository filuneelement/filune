import type { ReadingEvidence } from './evidence'

const chapters = [
  { id: 1, question: 'How do private standards, outward expression and stress responses fit together?',
    assemblyChapters: ['CH-02'], topics: ['personality'], knowledge: ['capacity'] },
  { id: 2, question: 'Which abilities already work, what helps develop them and what is only active in a particular period?',
    assemblyChapters: [], topics: ['strength', 'study'], knowledge: ['formed_resource_support', 'pressure_through_learning', 'learning_and_application', 'learning_support_under_pressure', 'resource_supports_peer_formation', 'earning_environment', 'adaptive_economic_skill'] },
  { id: 3, question: 'What creates difficulty, what helps handle it and which burden remains?',
    assemblyChapters: [], topics: ['challenge'], knowledge: ['capacity_by_demand', 'incoming_skill_checks_pressure', 'killing_functions_stopped', 'branch_pressure_response', 'peer_checks_wealth_pressure', 'work_and_responsibility', 'pressure_through_learning', 'pressure_source_stopped', 'necessary_controller', 'local_function_damage'] },
  { id: 4, question: 'How does the reader relate to others, and what does each relevant palace and significator contribute?',
    assemblyChapters: ['CH-06'], topics: ['relationship'], knowledge: ['peer_support_limits', 'childhood_wealth_pressure', 'kinship', 'kinship_function_and_root', 'palace_protective_role', 'active_peer_resource_protection', 'conditional_natal_peer_resource_protection', 'peer_checks_wealth_pressure', 'stopped_father_wealth_function'] },
  { id: 5, question: 'Which work can use these abilities, and what helps or harms continuity, responsibility and recognition?',
    assemblyChapters: ['CH-04'], topics: ['work', 'study'], knowledge: ['officer_work_friction', 'branch_officer_work_constraints', 'pressure_through_learning', 'branch_pressure_response', 'officer_and_killing_function', 'officer_and_shared_standing', 'work_and_responsibility', 'wealth_and_work', 'earning_environment'] },
  { id: 6, question: 'What creates earning opportunities, and which distinct paths affect acquisition, retention or burdens?',
    assemblyChapters: ['CH-05'], topics: ['money'], knowledge: ['absence_of_stem_wealth_feed', 'branch_earning_opportunity', 'rooted_earning_environment', 'earning_environment', 'unrooted_wealth', 'wealth_and_work', 'peer_checks_wealth_pressure', 'economic_activity_delay', 'pressure_source_stopped'] },
  { id: 7, question: 'What changes in the dated windows, what activity is supported, and what helps, interferes or remains difficult?',
    assemblyChapters: ['CH-08', 'CH-09', 'CH-10'], topics: ['daewoon', 'year', 'month'], knowledge: ['period_earning_activity', 'childhood_wealth_pressure', 'incoming_skill_checks_pressure', 'killing_functions_stopped', 'formed_resource_support', 'childhood_learning_environment', 'learning_support_under_pressure', 'change_and_protection', 'pressure_source_stopped', 'economic_activity_delay'] },
]
const periodMechanisms = ['incoming_skill_checks_pressure', 'killing_functions_stopped', 'formed_resource_support',
  'childhood_wealth_pressure', 'wealth_and_work', 'peer_checks_wealth_pressure']

export function writingGuide(evidence: ReadingEvidence, eligibleIds: readonly string[]) {
  const eligible = new Set(eligibleIds)
  const usable = (ids: readonly string[]) => [...new Set(ids.filter(id => eligible.has(id)))]
  const notes = evidence.interpretationKnowledge.applied.filter(note => eligible.has(note.id))
    .map(note => ({ id: note.id, scopeId: note.scopeId, subject: note.subject, basisIds: usable(note.basisIds) }))
    .filter(note => note.basisIds.length)
  const periods = evidence.scopes.filter(scope => scope.scope !== 'natal' && scope.publicationPeriod)
  return {
    use: 'Use each chapter question to select adjudicated mechanisms, then read their countereffects and recorded limits in the same scope. Reference IDs in internal paths locate evidence. Only eligibleCitationIds can be used as evidenceIds.',
    natalStructureFields: ['patternContext', 'roleDecisions', 'structuralSuccess', 'damagePaths',
      'resolutionPaths', 'branchDamage', 'capacityBasis'],
    family: evidence.scopes.filter(scope => scope.scope === 'natal' || scope.childhood && scope.publicationPeriod)
      .flatMap(scope => scope.structuralInterpretation.family.map(group => ({
        scopeId: scope.id, ...group,
        palaceCitationIds: usable(group.palaceIds.map(id => `palace:${scope.id}:${id}`)),
        functionIds: usable(scope.stemFacts.filter(fact => group.stemIds.includes(fact.source.id)
          || group.stemIds.includes(fact.target.id)).map(fact => fact.id)),
        protectionAndDamageIds: usable(scope.branchDamage.paths.flatMap((path, index) =>
          [path.sourceEntityId, path.targetEntityId, path.protection?.entityId].some(id =>
            id && [...group.palaceIds, ...group.branchIds].includes(id)) ? [`branch-effect:${scope.id}:${index}`] : [])),
      }))),
    chapters: chapters.map(({ id, question, assemblyChapters, topics, knowledge }) => ({
      id, question,
      semanticUnitIds: usable(evidence.semanticUnits.filter(unit =>
        unit.meaningRef.producer !== 'judgment' && topics.includes(unit.topic)
        || id === 1 && ['pattern', 'role_assignment', 'role_function'].includes(unit.meaningRef.kind) && unit.scope === 'natal'
        || unit.allowedChapterIds.some(chapter => assemblyChapters.includes(chapter))).map(unit => unit.id)),
      structuralExplanationIds: evidence.approvedMeanings.filter(unit => topics.includes(unit.domain)).map(unit => unit.id),
      mappings: notes.filter(note => knowledge.includes(note.subject)),
      ...(id === 1 ? { personalityIds: usable(evidence.personality.natal?.facts.map(fact => fact.id) ?? []) } : {}),
    })),
    periods: periods.map(scope => {
      const intent = scope.periodIntent
      const activityRefs = usable([...(intent?.candidates.flatMap(candidate => candidate.evidenceIds ?? []) ?? []),
        ...(intent?.earningChange?.addedRefs ?? []), ...(intent?.earningChange?.continuingRefs ?? [])])
      return {
        scopeId: scope.id,
        compareWithScopeId: scope.placement === 'current' && scope.scope === 'greatLuck'
          ? periods.find(prior => prior.scope === 'greatLuck' && prior.placement === 'previous')?.id ?? scope.parentScopeId
          : scope.placement === 'next' && scope.scope === 'greatLuck'
            ? periods.find(prior => prior.scope === 'greatLuck' && prior.placement === 'current')?.id ?? scope.parentScopeId
            : scope.parentScopeId,
        mechanismIds: [...periodMechanisms, 'work_and_responsibility', 'economic_activity_delay',
          'pressure_source_stopped', 'learning_support_under_pressure'].flatMap(subject => notes
          .filter(note => note.scopeId === scope.id && note.subject === subject).map(note => note.id)),
        stoppedPathIds: usable(scope.structuralInterpretation.stoppedCombinations.map(event => event.combinationId)),
        ...(intent?.candidates.length ? { activityCandidateId: intent.candidateId, activityRefs } : {}),
        supportIds: usable([...(intent?.scopeSupportPathIds ?? []),
          ...scope.branchDamage.protectivePaths.map((_, index) => `branch-protection:${scope.id}:${index}`),
          ...scope.structuralInterpretation.branchEarning.flatMap(path =>
            path.relationIds.map(id => `flow:${scope.id}:${id}`)),
          ...scope.roleDecisions.filter(role => role.role === 'GuEung'
            && ['operating', 'reduced'].includes(role.current?.currentFunction ?? ''))
            .map(role => `role:${scope.id}:${role.roleId}`)]),
        interferenceIds: usable([...(intent?.scopeInterferencePathIds ?? []), ...(intent?.earningChange?.interferenceRefs ?? [])]),
        outcomeIds: usable(evidence.outcomes.filter(outcome => outcome.scopeId === scope.id).map(outcome => outcome.id)),
      }
    }),
    periodInterpretation: 'Lead with the consequential new or stopped function in the dated scope. Connect what the reader might pursue, the means, any supported change of setting or process, the life domain, help and resistance, and what remains possible or difficult. An activity candidate can support this interpretation; a carried economic route does not supersede a new functional change. Compare direct and carried paths with the comparison scope, and preserve residual harm and uncertainty. Candidate activity, customer goals, matched goal assessments and actual outcomes are distinct. An overall grade does not decide a specific life tendency.',
  }
}
