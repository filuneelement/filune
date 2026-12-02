import dayPillars from '../../../docs/source/personality/일주풀이.md?raw'
import tenGods from '../../../docs/source/personality/십성.md?raw'
import stems from '../../../docs/source/primary/01-간지론.md?raw'
import uses from '../../../docs/source/primary/02-용신론.md?raw'
import family from '../../../docs/source/primary/03-육친론.md?raw'
import timing from '../../../docs/source/primary/04-행운론.md?raw'
import patterns from '../../../docs/source/primary/05-격국론.md?raw'
import relations from '../../../docs/source/primary/06-합충형파해.md?raw'
import examples from '../../../docs/source/primary/07-사주풀이예시.md?raw'
import { DAY_PILLAR_PROFILES } from '../../personality/knowledge/dayPillarProfiles'
import { DAY_STEM_PROFILES } from '../../personality/knowledge/dayStemProfiles'
import { TEN_GOD_PROFILES } from '../../personality/knowledge/tenGodProfiles'

const documents = {
  'personality-일주풀이': dayPillars, 'personality-십성': tenGods, 'primary-01': stems, 'primary-02': uses,
  'primary-03': family, 'primary-04': timing, 'primary-05': patterns, 'primary-06': relations, 'primary-07': examples,
}
const lines = Object.fromEntries(Object.entries(documents).map(([id, source]) => [id, source.split(/\r?\n/u)]))
const provenanceRange = /\/([^/]+)\.md#L(\d+)(?:-L(\d+))?$/u
const privateOrPredictive = /https?:|@|\d{4}\s*년|\d{2,4}[-.]\d{2,4}[-.]\d{2,4}|실제\s*(사례|인물)|내담자|고객|상담|유명인|연예인|스승님|선생님|사망|출산|이혼|질병|남편\s*덕|아내\s*덕|자살|환자|생년월일|우울함|[가-힣]{2,4}\s*씨(?:[는가의]|\s)/u

function approvedRanges(notes: readonly { sourceRef?: string; fields: readonly string[]; confidence?: string }[], source: string, limit: number) {
  return [...new Set(notes.filter(note => note.confidence === 'source_explicit' || note.confidence === 'source_synthesis')
    .filter(note => !note.fields.every(field => ['dayBranchTenGod', 'twelveLifeStage'].includes(field)))
    .flatMap(note => {
      const match = provenanceRange.exec(note.sourceRef ?? '')
      if (!match || `personality-${match[1]}` !== source) return []
      const start = Number(match[2]), end = Number(match[3] ?? match[2])
      if (end < start || end - start > 12) return []
      const passage = lines[source]?.slice(start - 1, end) ?? []
      const ranges: string[] = []
      let cleanStart = -1
      for (let i = 0; i <= passage.length; i++) {
        const clean = Boolean(passage[i]?.trim()) && !privateOrPredictive.test(passage[i])
        if (clean && cleanStart < 0) cleanStart = i
        if (!clean && cleanStart >= 0) {
          ranges.push(`${source}:L${start + cleanStart}-L${start + i - 1}`)
          cleanStart = -1
        }
      }
      return ranges
    }))].slice(0, limit)
}

export function personalityPassageRefs(dayStem: string, dayPillar: string, tenGodsPresent: readonly string[]) {
  const stem = DAY_STEM_PROFILES[dayStem as keyof typeof DAY_STEM_PROFILES]
  const day = DAY_PILLAR_PROFILES[dayPillar as keyof typeof DAY_PILLAR_PROFILES]
  return {
    dayStem: approvedRanges(stem?.evidenceNotes ?? [], 'personality-일주풀이', 3),
    dayPillar: [...approvedRanges(day?.evidenceNotes ?? [], 'personality-일주풀이', Number.POSITIVE_INFINITY),
      ...(dayPillar === '辛酉' ? ['personality-일주풀이:L4016-L4023'] : [])],
    tenGod: [...new Set(tenGodsPresent)].flatMap(god =>
      approvedRanges(TEN_GOD_PROFILES[god as keyof typeof TEN_GOD_PROFILES]?.evidenceNotes ?? [], 'personality-십성', 2)),
  }
}

// Only reviewed general passages from examples and theory enter the payload.
const primaryRanges: Readonly<Record<string, string>> = {
  'primary-01:L176-L176': 'root evidence; does not establish strength',
  'primary-01:L290-L291': 'relative root strength informs capacity; assess the active support and burden paths',
  'primary-02:L42-L42': 'resource-centered structure with operating output',
  'primary-03:L19-L19': 'traditional family associations; FILUNE role and family status take precedence',
  'primary-03:L116-L116': 'palace and significator review; no event prediction',
  'primary-04:L84-L84': 'interpret relative burden only when the engine has evaluated the relation',
  'primary-05:L357-L358': 'resource-centered pattern with an established output response to pressure',
  'primary-06:L265-L266': 'relationship context; current Authority governs the effectiveness of any protection',
  'primary-07:L107-L108': 'period intentions and outcomes stay separate; use evaluated scope boundaries',
  'primary-07:L1562-L1562': 'use the skill response only when the adjudicated path is operational',
  'primary-07:L1564-L1564': 'use the pressure mechanism only when the corresponding feed and control are established',
  'primary-07:L3188-L3188': 'use only for an adjudicated, effective combination by output against killing pressure',
  'primary-07:L1670-L1670': 'separate local damage from the overall pattern',
  'primary-07:L99-L99': 'officer and killing can matter outside the main useful role; individual Authority exceptions take precedence',
  'primary-07:L2378-L2378': 'only for a verified pattern that requires killing to regulate the blade',
  'primary-07:L1420-L1426': 'officer participation in peer support can condition shared standing; preserve original labels and keep actual credit separate',
  'primary-07:L1630-L1630': 'peer protection applies when the directed protective path operates',
  'primary-07:L1966-L1966': 'independent protection can coexist with a competing wealth feed and resource damage',
  'primary-07:L1073-L1074': 'distinguish learning support from applied skills using the evaluated root and role',
  'primary-07:L2032-L2036': 'differentiate the expression of a useful function from the strength of its root',
  'primary-07:L2131-L2133': 'use only the corresponding rooted or unrooted kinship function; family behavior is independent',
  'primary-07:L2128-L2129': 'separate output, wealth roots and realized economic results',
  'primary-07:L2185-L2188': 'consider wealth gaining a root through luck when evaluating economic opportunity',
  'primary-07:L2149-L2149': 'resource and wealth interaction may constrain a route',
  'primary-07:L2280-L2281': 'scope this resource and wealth interaction to the evaluated timing',
  'primary-07:L2322-L2323': 'scope the delay mechanism to the evaluated combination',
  'primary-07:L3130-L3130': 'do not infer realized loss from a stopped participant',
}
const excerptLimits: Readonly<Record<string, readonly [string, string]>> = {
  'primary-07:L1562-L1562': ['내 재주로서 난제를 해결할 수 있는', '해결사적인 기질을 가질 수도 있고'],
  'primary-07:L1564-L1564': ['계수가 갑목을 생하고', '편관이 살아나게 된다는 것.'],
  'primary-07:L3188-L3188': ['상관(내 아이디어로)', '난제(칠살)을 해소하는 모양'],
}

export function sourcePassages(refs: readonly string[]) {
  return [...new Set(refs)].flatMap(ref => {
    const match = /^([^:]+):L(\d+)-L(\d+)$/u.exec(ref)
    if (!match || !lines[match[1]] || (match[1].startsWith('primary-') && !primaryRanges[ref])) return []
    let text = lines[match[1]].slice(Number(match[2]) - 1, Number(match[3])).join('\n').trim()
    const limit = excerptLimits[ref]
    if (limit) {
      const from = text.indexOf(limit[0]), to = text.indexOf(limit[1], from)
      if (from < 0 || to < from) return []
      text = text.slice(from, to + limit[1].length)
    }
    return text ? [{ id: ref, text, applicability: primaryRanges[ref] ?? 'Approved personality provenance. Read with evaluated traits; no event or identity inference.' }] : []
  })
}
