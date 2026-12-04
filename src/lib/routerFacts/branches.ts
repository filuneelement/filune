import { calculateTenGod } from '../dayRelationships'
import { HIDDEN_STEM_ROLE_TABLE } from '../hiddenStemRoleTable'
import { BREAKS, CLASHES, HARMS, WONJIN, hasGroup, hasPair, isHalfCombination, isPunishmentPair, SEASON_COMBINATIONS, SIX_COMBINATIONS, THREE_COMBINATIONS, THREE_PUNISHMENTS } from './relationCatalog'
import { recordId } from './types'
import type { RootState, Scope, ScopeRootFact, StemParticipant } from './types'

export type BranchParticipant = { id: string; branch: keyof typeof HIDDEN_STEM_ROLE_TABLE; scope: Scope }
const sameElement = (a: string, b: string) => ['比肩', '劫財'].includes(calculateTenGod(a, b))
const rules = [
  ['six_combination', (a: string, b: string) => hasPair(SIX_COMBINATIONS, a, b)],
  ['half_combination', isHalfCombination],
  ['clash', (a: string, b: string) => hasPair(CLASHES, a, b)],
  ['punishment', isPunishmentPair],
  ['break', (a: string, b: string) => hasPair(BREAKS, a, b)],
  ['harm', (a: string, b: string) => hasPair(HARMS, a, b)],
  ['wonjin', (a: string, b: string) => hasPair(WONJIN, a, b)],
] as const

export function branchRelations(scopeId: string, branches: readonly BranchParticipant[]) {
  const pairs = branches.flatMap((a, i) => branches.slice(i + 1).flatMap((b) => rules.flatMap(([kind, match]) =>
    match(a.branch, b.branch) ? [{ id: recordId('p0-branch-relation', [scopeId, kind, a.id, b.id]),
      kind, participants: [a.id, b.id] }] : [])))
  const triples = branches.flatMap((a, i) => branches.slice(i + 1).flatMap((b, j) => branches.slice(i + j + 2).flatMap(c =>
    hasGroup(THREE_PUNISHMENTS, [a.branch, b.branch, c.branch])
      ? [{ id: recordId('p0-branch-relation', [scopeId, 'punishment', a.id, b.id, c.id]), kind: 'punishment' as const,
        participants: [a.id, b.id, c.id] }] : [])))
  return [...pairs, ...triples]
}

export function formations(scopeId: string, pool: readonly BranchParticipant[]) {
  const groups = [
    ...THREE_COMBINATIONS.map((branches, i) => ({ branches, elementStem: ['壬', '甲', '丙', '庚'][i], seasonal: false })),
    ...SEASON_COMBINATIONS.map((branches, i) => ({ branches, elementStem: ['甲', '丙', '庚', '壬'][i], seasonal: true })),
  ]
  return groups.flatMap(({ branches, elementStem, seasonal }) => {
    const members = pool.filter((item) => branches.includes(item.branch))
    const distinct = new Set(members.map((item) => item.branch))
    const kind = distinct.size === 3 ? seasonal ? 'season' : 'three'
      : !seasonal && distinct.size === 2 && members.some((item) => item.branch === branches[1]) ? 'half' : null
    return kind ? [{ id: recordId('p0-formation', [scopeId, kind, branches]), kind, elementStem,
      participants: members.map((item) => item.id) }] : []
  })
}

/** Router v1.2 facts. Keep the paid runtime's legacy adjudication independent. */
export function resolveRouterBranchFacts(scopeId: string, direct: readonly BranchParticipant[],
  inherited: readonly RouterBranchChange[] = []) {
  const ids = new Set(direct.map(branch => branch.id))
  const relations = branchRelations(scopeId, direct).filter(({ kind }) =>
    kind !== 'break' && kind !== 'harm' && kind !== 'wonjin')
  const strength = formations(scopeId, direct)
  const bindings = relations.filter(({ kind }) => kind === 'six_combination' || kind === 'half_combination')
  const isContact = ({ kind }: RouterBranchChange) => kind === 'clash' || kind === 'punishment'
  const natalIds = new Set(direct.filter(branch => branch.scope === 'natal').map(branch => branch.id))
  const inheritedOutsideRange = inherited.filter(change => change.participants.some(id => !ids.has(id))
    && change.participants.some(id => natalIds.has(id)))
  const carried = inheritedOutsideRange.filter(change => !isContact(change))
  const confirmedBindings = [...bindings, ...strength, ...carried]
  const assess = (relation: RouterBranchChange, affectedIds: readonly string[]) => ({
    ...relation,
    members: affectedIds.map(id => {
      const protectedBy = relation.kind === 'clash' ? relation.participants : [id]
      const protectionRefs = confirmedBindings.filter(binding =>
        protectedBy.some(participant => binding.participants.includes(participant))).map(binding => binding.id)
      return { id, protectionRefs, protection: protectionRefs.length ? 'protected' : 'unprotected',
        harmfulAction: protectionRefs.length ? 'excluded_by_protection' : 'applies' }
    }),
    ...(relation.kind === 'clash' ? { movement: 'possible' } : {
      aptitude: 'retained', form: relation.participants.length === 3 ? 'complete' : 'pair',
    }),
  })
  const protectiveEffects = relations.filter(isContact).map(relation => assess(relation, relation.participants))
  const carriedContacts = inheritedOutsideRange.filter(isContact).map(relation =>
    assess(relation, relation.participants.filter(id => natalIds.has(id))))
  const completeGroups = strength.filter(group => group.kind === 'three' || group.kind === 'season')
  const bonding = [...bindings.map(binding => {
    const pair = direct.filter(branch => binding.participants.includes(branch.id))
    const centerPresent = binding.kind === 'half_combination' && THREE_COMBINATIONS.some(group =>
      pair.every(member => group.includes(member.branch)) && pair.some(member => member.branch === group[1]))
    const strengthens = binding.kind === 'half_combination'
      && centerPresent
      && strength.some(formation => formation.kind !== 'season' && binding.participants.every(id => formation.participants.includes(id)))
    return { ...binding, formsOrParticipatesInElementStrength: strengthens,
      ...(binding.kind === 'half_combination' ? { centerPresent } : {}),
      membersRetainIndependentFunction: true,
      ...(!strengthens ? { independentFunction: 'slightly_weakened' } : {}) }
  }), ...completeGroups.map(group => ({ ...group, formsOrParticipatesInElementStrength: true,
    membersRetainIndependentFunction: true }))]
  const repetitions = new Map<string, typeof bonding>()
  for (const bond of bonding) {
    const pair = bond.participants.map(id => direct.find(branch => branch.id === id)?.branch).sort().join('')
    const key = bond.kind + ':' + pair
    repetitions.set(key, [...(repetitions.get(key) ?? []), bond])
  }
  return { relations: [...relations, ...completeGroups], bonding, strength, protectiveEffects, carried, carriedContacts,
    reinforcedBonds: [...repetitions.values()].filter(group => group.length > 1).map(group => group.map(bond => bond.id)),
    changes: [...bonding, ...strength.filter(group => group.kind === 'half'), ...protectiveEffects] }
}

type RouterBranchChange = { id: string; kind: string; participants: readonly string[] }

export function roots(scopeId: string, stems: readonly StemParticipant[], pool: readonly BranchParticipant[],
  formed: readonly { id: string; elementStem: string }[]) {
  const facts: ScopeRootFact[] = stems.flatMap((stem) => pool.flatMap((branch) => HIDDEN_STEM_ROLE_TABLE[branch.branch]
    .filter((root) => sameElement(stem.stem, root.stem))
    .map((root) => ({ id: recordId('p0-root', [scopeId, stem.id, branch.id, root.stem]), stemEntityId: stem.id,
      branchEntityId: branch.id, hiddenStem: root.stem, sourceClass: root.role }))))
  const states = stems.map((stem) => {
    const matching = facts.filter((fact) => fact.stemEntityId === stem.id)
    const formationIds = formed.filter((item) => sameElement(item.elementStem, stem.stem)).map((item) => item.id)
    const state: RootState = formationIds.length ? 'strengthened' : !matching.length ? 'absent'
      : 'present'
    return { entityId: stem.id, state, factIds: matching.map((fact) => fact.id), formationIds }
  })
  return { facts, states }
}
