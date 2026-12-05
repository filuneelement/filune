type Chapter = { id: string; subtitle: string; paragraphs: string[] }
type Manuscript = { greeting: string; chapters: Chapter[] }

export function personalJudgmentGuidance(standards: string, router: string): { standards: string; router: string } {
  const withoutSection = (text: string, start: string, end: string) => {
    const from = text.indexOf(start)
    const to = text.indexOf(end, from + start.length)
    if (from < 0 || to < 0) throw new Error('Unable to locate compatibility guidance section')
    return text.slice(0, from) + text.slice(to)
  }
  return {
    standards: withoutSection(standards, '## 2. 궁합 ', '## 3. 격국'),
    router: withoutSection(router, '## R-15. 궁합 ', '## R-16. 상품별'),
  }
}

export const personalRuleChecks = ['G-01', 'G-14', 'G-15', 'R-06', 'Z-03', 'T-09', 'T-12', 'P-04', 'K-07', 'L-10', 'W-16']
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
  'Before drafting, complete the required R-06 review. For each relevant scope, first record the useful factor, support, defect, remedy and unresolved issue, distinguishing hypothetical from actual emergence. ' +
  'For P-03 through P-06, read the full relevant day-pillar entry and compare its personality and partner-relationship traits with the natal chart and day-stem strength. Carry the supported traits and what qualifies them into the chapter 1 and partner-relationship findings. ' +
  'Lead the findings for each chapter with a customer-facing conclusion and the relevant source and chart basis. State what that basis determines or qualifies in the conclusion. Lead chapter 1 with a supported day-pillar personality finding, and ground chapter 2 in evidence about what the person can learn or do. ' +
  'Keep period-specific effects in the relevant period unless the natal chart independently supports the same conclusion as an ongoing trait, talent or career tendency. In family findings, state the kind and limit of support at the specificity the chart supports. ' +
  'Carry forward the R-02 determination into that same review: compare each luck stem with the hidden stems of the natal month branch, identify any qualifying useful factor that actually emerges under G-03, and explain its role in that period. ' +
  'When a combination is effective, record both the path it resolves and the independent function that stops afterward. Then record whether the remaining pressure reaches the day stem and what allows it to bear that pressure. ' +
  'When output acts on the proper officer, apply G-14 in the existing review: distinguish the acting ten god, overcoming versus combination, and the officer function that remains after any protection. Ground the practical consequence in that specific interaction. ' +
  'When an interaction changes a role, use the existing R-06 review to identify what it resolves, what it preserves, and what it impairs. Record a lost route to recognition only when the chart supports both the route and its interruption. Derive each conclusion from the chart in scope and use worked examples to compare conditions. Treat actual credit attribution as unverified. ' +
  'Keep this review separate from the customer manuscript.'

export const koreanPersonalFormatInstructions =
  '집필 전 각 장에서 독자가 새로 알게 될 생활 판단을 근거와 연결한다. 성격에는 명식으로 보정한 일주 성향을 담고, 재능에서는 익혀서 해낼 수 있는 일을 설명한다. 관계·직업·재물·운에서도 그 장에서 드러나는 조건이나 결과를 쓴다. ' +
  '소제목이나 본문 첫 문장에서 판단을 분명히 전하고, 상황·행동·이유·결과를 필요한 순서로 이어 쓴다. 근거가 있는 조건은 구체적으로 말하고, 이미 내린 결론을 방어적 단서로 흐리거나 확인되지 않은 사건을 사실로 쓰지 않는다. ' +
  '반환 전 실제 초안의 각 장 첫 판단을 그 장의 근거와 적용 범위에 대조한다. 성격 장의 일주 성향 누락, 장 사이 중복, 가족 항목의 의미 없는 기본 상태, 모호한 문장과 근거보다 강해진 결론을 고친다. 수정한 원고만 반환한다. ' +
  '모호한 문장은 누가 무엇을 하는지 확인하고, 공유하는 서술어를 각 대상에 따로 붙여 읽는다. 어색하면 문장을 나누거나 전하려던 판단만 남긴다. 예시는 근거 있는 판단을 이해하는 데 필요할 때 쓴다. ' +
  '요구·조건·부담·여건이 판단의 핵심이면 무엇을 가리키고 무엇이 달라지는지 근거가 닿는 범위에서 밝힌다. 뜻이 이미 분명하면 반복 설명을 덜고, 확인되지 않은 사건이나 행동으로 구체화하지 않는다. ' +
  '소제목 없이 본문의 요지를 한 문장으로 말해 본다. 결론 뒤의 문장은 새 이유·조건·결과가 있을 때 남기고, 별도로 보탠 성향이나 행동은 그 자체의 근거를 확인한다. 무엇이 달라지는지 모호하면 대상과 결과의 관계를 생활어로 다시 쓴다. ' +
  '각 장의 요지를 한 문장으로 대조해 같은 판단이 반복되면 근거가 가장 직접적인 장에 둔다. 특정 운의 변화는 원국 근거가 따로 있을 때만 타고난 성향이나 재능에 연결한다. 가족의 도움은 근거로 확인되는 형태까지만 쓰고, 예시를 빼면 판단이 남지 않는 문단은 줄인다. ' +
  '한국어 종합 본문은 약 11,500자를 목표로 하며 근거가 있는 설명으로 분량을 채운다. ' +
  'Use chapter IDs 1 through 7 in order. In chapter 4 put each of 아버지와의 인연, 어머니와의 인연, 자식과의 인연 on its own line. ' +
  'In chapter 7 put each period as a standalone line: year and month for great/yearly luck, year/month/day for monthly luck and the daily date. ' +
  'Use ~ for ranges and repeat the year at both ends. Keep astrology terminology out of the customer manuscript.'

export function hasRuleReview(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== personalRuleChecks.length) return false
  const remaining = new Set(personalRuleChecks)
  return value.every(item => item && remaining.delete(item.rule)
    && (item.status === 'applied' || (item.rule !== 'R-06' && item.status === 'not_applicable'))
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
