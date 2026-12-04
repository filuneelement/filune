type Chapter = { id: string; subtitle: string; paragraphs: string[] }
type Manuscript = { greeting: string; chapters: Chapter[] }

export const personalRuleChecks = ['G-01', 'G-14', 'G-15', 'Z-03', 'T-09', 'T-12', 'P-04', 'K-07', 'L-10', 'W-16']
export const ruleReviewSchema = {
  type: 'array',
  items: {
    type: 'object', additionalProperties: false, required: ['rule', 'status', 'basis', 'finding'],
    properties: {
      rule: { type: 'string', enum: personalRuleChecks },
      status: { type: 'string', enum: ['applied', 'not_applicable'] },
      basis: { type: 'string' },
      finding: { type: 'string' },
    },
  },
}

export const ruleReviewInstructions = 'Return a private ruleReview with exactly one entry per rule listed in its schema. ' +
  'For each entry give the chart fact or relationship (basis) and the resulting judgment (finding). ' +
  'Use not_applicable only with the reason the condition is absent. Include natal and relevant luck scopes where applicable. ' +
  'Keep this review separate from the customer manuscript.'

export const koreanPersonalFormatInstructions =
  'Use chapter IDs 1 through 7 in order. In chapter 4 put each of 아버지와의 인연, 어머니와의 인연, 자식과의 인연 on its own line. ' +
  'In chapter 7 put each period as a standalone line: year and month for great/yearly luck, year/month/day for monthly luck and the daily date. ' +
  'Use ~ for ranges and repeat the year at both ends. Keep astrology terminology out of the customer manuscript.'

export function hasRuleReview(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== personalRuleChecks.length) return false
  const remaining = new Set(personalRuleChecks)
  return value.every(item => item && remaining.delete(item.rule)
    && ['applied', 'not_applicable'].includes(item.status)
    && typeof item.basis === 'string' && item.basis.trim()
    && typeof item.finding === 'string' && item.finding.trim())
}

const familyHeadings = ['아버지와의 인연', '어머니와의 인연', '자식과의 인연']
const plainLine = (line: string) => line.trim().replace(/^[\s#*]+|[\s*]+$/gu, '')
const range = /^(\d{4})년\s+(\d{1,2})월(?:\s+(\d{1,2})일)?\s*~\s*(\d{4})년\s+(\d{1,2})월(?:\s+(\d{1,2})일)?$/u
const daily = /^\d{4}년\s+\d{1,2}월\s+\d{1,2}일$/u
const terminology = /[甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥]|(?:^|[^가-힣])(?:천간|지장간|일간|용신|상신|구응|기신|십성|십이운성|칠살|편관|편인|식신|정재|편재|비견|겁재|통근|투출|합거|육합|삼합|방합|반합|육충|편인도식|식신제살|살인상생|재생살|상관견관|상관패인|상관합살|정관격|정인격)(?=$|[^가-힣]|은|는|이|가|을|를|의|도|에|과|와|으로|에서)/u

export function personalManuscriptIssues(manuscript: Manuscript, locale: string): string[] {
  if (manuscript.chapters.map(chapter => chapter.id).join(',') !== '1,2,3,4,5,6,7') return ['chapter_order']
  if (locale !== 'ko') return []
  const issues: string[] = []
  const headings = manuscript.chapters[3].paragraphs.flatMap(paragraph => paragraph.split(/\r?\n/u)).map(plainLine)
  const family = headings.filter(line => familyHeadings.includes(line))
  if (family.join(',') !== familyHeadings.join(',')) issues.push('family_headings')
  const text = [manuscript.greeting, ...manuscript.chapters.flatMap(chapter => [chapter.subtitle, ...chapter.paragraphs])]
  if (text.some(segment => terminology.test(segment))) issues.push('astrology_terminology')
  let long = 0
  let monthly = 0
  let day = 0
  const lines = manuscript.chapters[6].paragraphs.flatMap(paragraph => paragraph.split(/\r?\n/u)).map(plainLine)
  for (const line of lines) {
    const period = range.exec(line)
    if (period) {
      const from = Number(period[1]) * 12 + Number(period[2])
      const to = Number(period[4]) * 12 + Number(period[5])
      if (!period[3] && !period[6] && to - from >= 12) long++
      else if (period[3] && period[6] && to - from === 1) monthly++
      else issues.push('period_granularity')
    } else if (daily.test(line)) day++
    else if (/^\d{4}년[^.!?]*[~–—]/u.test(line)) issues.push('period_granularity')
  }
  if (!long || monthly !== 1 || day !== 1) issues.push('period_headings')
  return [...new Set(issues)]
}
