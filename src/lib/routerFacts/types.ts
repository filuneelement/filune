import type { HiddenStemRole, TenGod } from '../dayRelationships'

export type Scope = 'natal' | 'greatLuck' | 'yearlyLuck' | 'monthlyLuck' | 'dailyLuck'
export type StemRuntime = 'active' | 'weakened' | 'stopped'
export type RootState = 'absent' | 'present' | 'strengthened' | 'weakened'
export type ScopeRootFact = {
  id: string
  stemEntityId: string
  branchEntityId: string
  hiddenStem: string
  sourceClass: HiddenStemRole
}
export type StemParticipant = {
  id: string
  stem: string
  scope: Scope
  position: 'year' | 'month' | 'day' | 'time' | 'luck'
  tenGod: TenGod
  dayMaster: boolean
}
export type StemRelationFact = {
  id: string
  action: 'generate' | 'control' | 'combine'
  source: StemParticipant
  target: StemParticipant
}
export const recordId = (prefix: string, parts: readonly string[]) => [prefix, ...parts].join(':')
