import type { TenGod } from '../../dayRelationships'
import { TEN_GOD_PROFILES } from '../../personality/knowledge/tenGodProfiles'
import { TEN_GOD_TO_PERSONALITY_ID } from '../../personality/types'

export function generalPeriodIntent(stem: TenGod | undefined, branch: TenGod | undefined) {
  return ([['stem', stem], ['branch', branch]] as const).flatMap(([axis, god]) => {
    if (!god) return []
    const profile = TEN_GOD_PROFILES[TEN_GOD_TO_PERSONALITY_ID[god]]
    return [{ axis, tenGod: god, possibleMotives: profile.coreDrive,
      sources: profile.evidenceNotes.filter(note => (note.fields as readonly string[]).includes('coreDrive'))
        .flatMap(note => 'sourceRef' in note && note.sourceRef ? [note.sourceRef] : []),
      applicability: 'General possibility. Use evaluated scope to qualify it. This does not establish a customer goal or an outcome.' }]
  })
}

// These are interpretation candidates for a period, never assertions about the customer.
type PeriodIntentCandidate = {
  domain: 'wealth_and_work' | 'work'
  direction: string
  motivation: string
  desiredResult: string
  activity: string
  sourceId: string
  applicability: string
  evidenceIds?: readonly string[]
}

export function periodIntent(stem: TenGod | undefined, branch: TenGod | undefined, peerFormationRefs: readonly string[] = [],
  earningActivityRefs: readonly string[] = []): PeriodIntentCandidate[] {
  if (stem === '偏財' && branch === '正官') return [{
    domain: 'wealth_and_work', direction: 'economic opportunity or a new undertaking alongside seeking an established role',
    motivation: 'explore an earning opportunity', desiredResult: 'an established role', activity: 'consider a new undertaking',
    sourceId: 'primary-07:L1205-L1210', applicability: 'Consider only in context of the evaluated natal and annual-parent paths.',
  }]
  if (stem === '正官' && (branch === '正財' || branch === '偏財')) return [{
    domain: 'wealth_and_work', direction: 'seeking a role or responsibilities that could improve earnings',
    motivation: 'seek a role', desiredResult: 'improved earnings', activity: 'pursue responsibility or a paying role',
    sourceId: 'primary-07:L2196-L2202', applicability: 'Check annual effects on both the role and earnings before judging either goal.',
  }]
  if (stem === '正官' && branch === '傷官' && peerFormationRefs.length) return [{
    domain: 'work', direction: 'seeking a role through a possible change of activity with peers',
    motivation: 'seek a role', desiredResult: 'changed responsibilities', activity: 'consider collaborative change',
    sourceId: 'primary-07:L1149-L1151', applicability: 'Requires an evaluated formation with a peer branch.',
    evidenceIds: peerFormationRefs,
  }]
  return earningActivityRefs.length ? [{
    domain: 'wealth_and_work', direction: 'pursuing paid opportunities through a skill active in this period',
    motivation: 'look for work where a skill has economic value', desiredResult: 'find a viable earning opportunity',
    activity: 'seek an assignment, offer or way to sell the work',
    sourceId: 'primary-07:L946-L949', applicability: 'A possible direction tied to the incoming branch. Assess interference and movement separately.',
    evidenceIds: earningActivityRefs,
  }] : []
}
