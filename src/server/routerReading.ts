import router from '../docs/router/00-통합명리라우터.md?raw'
import standards from '../docs/router/01-현행판단기준.md?raw'
import sourceIndex from '../docs/router/02-원자료참조표.md?raw'
import examples from '../docs/router/sources/primary/07-사주풀이예시.md?raw'
import compatibilitySource from '../lib/routerFacts/compatibility-source.txt?raw'
import { buildRouterChart } from '../lib/routerFacts/chart'
import { branchRelations } from '../lib/routerFacts/branches'
import { stemRelations } from '../lib/routerFacts/stems'
import type { BirthInput } from '../lib/canonical/types'
import { koreanPersonalFormatInstructions, personalJudgmentGuidance, ruleReviewInstructions, ruleReviewSchema } from './personalReadingChecks'

const sourceFiles = import.meta.glob<string>('../docs/router/sources/**/*.md', {
  eager: true, query: '?raw', import: 'default',
})
const exampleRanges = [[85, 130], [425, 562], [688, 689], [870, 955], [1180, 1240], [1400, 1460], [1580, 1668],
  [1804, 1809], [1824, 1900], [1990, 2040], [2120, 2160], [2320, 2360], [2420, 2490], [2685, 2770], [3025, 3350]]
const exampleLines = examples.split(/\r?\n/u)
const excerpts = exampleRanges.map(([from, to]) => ({ from, to, text: exampleLines.slice(from - 1, to).join('\n') }))
function sourcesFor(pillars: readonly string[]) {
  return Object.entries(sourceFiles).map(([path, text]) => {
    const relative = path.split('/sources/')[1]
    if (path.endsWith('/07-사주풀이예시.md')) return { path: relative, excerpts }
    if (!path.endsWith('/일주풀이.md')) return { path: relative, text }
    const lines = text.split(/\r?\n/u)
    const headings = lines.flatMap((line, index) => /^\s*\d{1,2}[.)]\s*\S.{0,12}일주/u.test(line) ? [index] : [])
    const passages = headings.flatMap((index, offset) => {
      const pillar = pillars.find(value => lines[index].includes(value))
      if (!pillar) return []
      const end = headings[offset + 1] ?? lines.length
      return [{ pillar, from: index + 1, to: end, text: lines.slice(index, end).join('\n') }]
    })
    if (new Set(passages.map(passage => passage.pillar)).size !== new Set(pillars).size) {
      throw new Error('Applicable day-pillar source section missing')
    }
    return { path: relative, excerpts: passages }
  })
}
const personalGuidance = personalJudgmentGuidance(standards, router)
const personalInstructions = [personalGuidance.router, personalGuidance.standards, sourceIndex].join('\n\n')
const compatibilityInstructions = [router, standards, sourceIndex].join('\n\n')
type Locale = 'ko' | 'ja' | 'en'
type PersonalInput = { birth: BirthInput; locale: Locale; referenceTime: string }
type PairInput = { first: { birth: BirthInput }; second: { birth: BirthInput }; locale: Locale; referenceTime: string;
  relationshipStatus?: 'single' | 'dating' | 'partnered' | 'married' }
export type ReadingInput = PersonalInput | PairInput
export type Product = 'single-premium' | 'compatibility'
export type Manuscript = { greeting: string; chapters: { id: string; subtitle: string; paragraphs: string[] }[] }
export const promptVersion = 'router-v1.2.1'
function pairFacts(first: ReturnType<typeof buildRouterChart>, second: ReturnType<typeof buildRouterChart>) {
  const [a, b] = [first, second].map((chart, index) => {
    const natal = chart.current[0]
    const identify = <T extends { id: string }>(item: T) => ({ ...item, id: (index + 1) + ':' + item.id })
    return { stems: natal.stems.map(identify), branches: natal.branches.map(identify) }
  })
  return {
    stems: stemRelations('pair', [...a.stems, ...b.stems].filter(stem => !stem.dayMaster))
      .filter(relation => relation.source.id[0] !== relation.target.id[0])
      .map(({ source, target, action }) => ({ source: source.id, target: target.id, action })),
    branches: branchRelations('pair', [...a.branches, ...b.branches])
      .filter(relation => relation.participants.length === 2
        && new Set(relation.participants.map(id => id.split(':')[0])).size === 2
        && new Set(relation.participants.map(id => id.split(':')[1])).size === 1),
  }
}
const schema = {
  type: 'object', additionalProperties: false, required: ['greeting', 'chapters'],
  properties: { greeting: { type: 'string' }, chapters: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['id', 'subtitle', 'paragraphs'],
    properties: { id: { type: 'string' }, subtitle: { type: 'string' }, paragraphs: { type: 'array', items: { type: 'string' } } },
  } } },
}
export function buildRouterRequest(model: string, product: Product, input: ReadingInput) {
  const data = product === 'compatibility' && 'first' in input
    ? { first: buildRouterChart(input.first.birth, input.referenceTime), second: buildRouterChart(input.second.birth, input.referenceTime),
      relationshipStatus: input.relationshipStatus }
    : product === 'single-premium' && 'birth' in input ? buildRouterChart(input.birth, input.referenceTime) : undefined
  if (!data) throw new TypeError('Reading input does not match product')
  const charts = 'first' in data ? [data.first, data.second] : [data]
  const sources = sourcesFor(charts.flatMap(chart => chart.calendar.day.status === 'confirmed'
    ? [chart.calendar.day.value.ganZhi] : []))
  const personal = product === 'single-premium'
  const instructions = [personal ? personalInstructions : compatibilityInstructions, 'Return the customer-facing result in the supplied JSON response format and requested locale.',
    personal ? ruleReviewInstructions : '',
    personal && input.locale === 'ko' ? koreanPersonalFormatInstructions : '',
  ].filter(Boolean).join('\n\n')
  const responseSchema = personal ? { ...schema, required: [...schema.required, 'ruleReview'],
    properties: { ...schema.properties, ruleReview: ruleReviewSchema } } : schema
  return {
    model, instructions, store: false, max_output_tokens: 24000,
    input: JSON.stringify({ product, locale: input.locale, facts: data,
      ...('first' in data && { pairRelations: pairFacts(data.first, data.second) }), sources: product === 'compatibility'
      ? [...sources, { path: 'compatibility/궁합(2).docx', text: compatibilitySource }] : sources }),
    text: { format: { type: 'json_schema', name: 'filune_router_manuscript', strict: true, schema: responseSchema } },
  }
}
export function isManuscript(value: unknown): value is Manuscript {
  if (!value || typeof value !== 'object') return false
  const item = value as Manuscript
  return typeof item.greeting === 'string' && Array.isArray(item.chapters) && item.chapters.length > 0
    && item.chapters.every(chapter => chapter && typeof chapter.id === 'string' && typeof chapter.subtitle === 'string'
      && Array.isArray(chapter.paragraphs) && chapter.paragraphs.length > 0 && chapter.paragraphs.every(text => typeof text === 'string' && text.trim()))
}
