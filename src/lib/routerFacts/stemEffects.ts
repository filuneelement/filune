import type { TwelveStage } from '../twelveStages'
import type { RootState, StemRelationFact, StemRuntime } from './types'

export function generationCanReach(source: StemRuntime | undefined, target: StemRuntime | undefined, sourceRoot: RootState | undefined) {
  return (source === 'active' || source === 'weakened' && (sourceRoot === 'present' || sourceRoot === 'strengthened'))
    && (target === 'active' || target === 'weakened')
}

export type StemFunctionEffect = {
  relationFactId: string
  sourceEntityId: string
  targetEntityId: string
  kind: 'strengthen' | 'weaken' | 'drain'
  reducesFunction: boolean
  sourceRoot?: { state: RootState; factIds: readonly string[]; formationIds: readonly string[]; monthStage?: TwelveStage }
}

export function evaluateStemFunctionEffects(facts: readonly StemRelationFact[], runtime: ReadonlyMap<string, StemRuntime>,
  roots: readonly (NonNullable<StemFunctionEffect['sourceRoot']> & { entityId: string })[]): StemFunctionEffect[] {
  const root = new Map(roots.map(({ entityId, ...basis }) => [entityId, basis]))
  return facts.flatMap((fact): StemFunctionEffect[] => {
    const source = runtime.get(fact.source.id)
    const target = runtime.get(fact.target.id)
    if (!source || !target || source === 'stopped' || target === 'stopped') return []
    const sourceRoot = root.get(fact.source.id)
    const effect = { relationFactId: fact.id, sourceEntityId: fact.source.id, targetEntityId: fact.target.id,
      ...(sourceRoot ? { sourceRoot } : {}) }
    if (fact.action === 'control') return [{ ...effect, kind: 'weaken',
      reducesFunction: sourceRoot?.state === 'present' || sourceRoot?.state === 'strengthened' }]
    if (fact.action !== 'generate' || !generationCanReach(source, target, sourceRoot?.state)) return []
    return [{ ...effect, kind: 'strengthen', reducesFunction: false },
      { ...effect, targetEntityId: fact.source.id, kind: 'drain',
        reducesFunction: sourceRoot?.state === 'weakened' }]
  })
}

export function evaluateStemEffectiveness(runtime: ReadonlyMap<string, StemRuntime>, effects: readonly StemFunctionEffect[]) {
  return [...runtime].map(([entityId, state]) => {
    const applied = state === 'stopped' ? [] : effects.filter(({ targetEntityId }) => targetEntityId === entityId)
    const strengthened = applied.some(({ kind }) => kind === 'strengthen')
    const weakened = state === 'weakened' || applied.some(({ reducesFunction }) => reducesFunction)
    const currentFunction = state === 'stopped' ? 'inactive' : weakened ? 'reduced' : strengthened ? 'strengthened' : 'operating'
    return { entityId, currentFunction, strengthened, weakened, effects: applied }
  })
}

