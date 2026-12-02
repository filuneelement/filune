import type { ReadingEvidence } from './evidence'

const branchLabels = ['자수', '축토', '인목', '묘목', '진토', '사화', '오화', '미토', '신금', '유금', '술토', '해수']
const localizedGods = ['비견', '겁재', '식신', '상관', '정재', '편재', '정관', '편관', '정인', '편인']
const canonicalGods = ['比肩', '劫財', '食神', '傷官', '正財', '偏財', '正官', '偏官', '印綬', '偏印']
const branchGodClaim = new RegExp(`(${branchLabels.join('|')})\\s*(?:라는\\s*)?(${localizedGods.join('|')})`, 'gu')

export function contradictoryBranchGod(text: string, periodIds: readonly string[], evidence: ReadingEvidence) {
  for (const [claim, branch, god] of text.normalize('NFKC').matchAll(branchGodClaim)) {
    const symbol = branches[branchLabels.indexOf(branch)]
    const actual = new Set(evidence.scopes.filter(scope => scope.scope === 'natal' || periodIds.includes(scope.id))
      .flatMap(scope => scope.branchContexts.filter(participant => participant.branch === symbol)
        .flatMap(participant => participant.tenGod ? [participant.tenGod] : [])))
    if (actual.size === 1 && [...actual][0] !== canonicalGods[localizedGods.indexOf(god)]) {
      const expected = localizedGods[canonicalGods.indexOf([...actual][0])]
      if (expected) return `${claim} → ${branch} ${expected}; express this in customer language.`
    }
  }
}

const zone = 'Asia/Seoul'
const locales = { ko: 'ko-KR', ja: 'ja-JP', en: 'en-GB' }
const stems = '甲乙丙丁戊己庚辛壬癸'
const branches = '子丑寅卯辰巳午未申酉戌亥'
const koreanStems = '갑을병정무기경신임계'
const koreanBranches = '자축인묘진사오미신유술해'
const dayPillar = new RegExp(`([${stems}][${branches}]|[${koreanStems}][${koreanBranches}])(?:\\s*(?:日|일(?!주|간|상|정)|day\\b))`, 'giu')
const branchClaim = new RegExp(`^\\s*(?:,\\s*)?(?:日支は|の支は|(?:의\\s*)?(?:지지|가지)(?:는|가)|(?:the\\s+)?(?:day )?branch\\s*(?:is|:)\\s*)\\s*([${branches}${koreanBranches}])(?=$|[\\s.,。]|[야다로이で]|이다)`, 'iu')
const yearFirst = /\b(\d{4})\s*(?:년\s*|年\s*|[-/.])\s*(\d{1,2})\s*(?:월\s*|月\s*|[-/.])\s*(\d{1,2})(?!\d)/gu
const monthDay = /(?<!\d)(\d{1,2})\s*(?:월|月)\s*(\d{1,2})\s*(?:일|日)/gu
const englishMonths = 'January February March April May June July August September October November December'.split(' ')
const englishDate = new RegExp(`\\b(?:(\\d{1,2})\\s+(${englishMonths.join('|')})|(${englishMonths.join('|')})\\s+(\\d{1,2})),?\\s+(\\d{4})\\b`, 'giu')
const scopeBoundary = /^\s*(?:대운|세운|월운|大運|歳運|月運|cycle|period)?\s*(?:이|가|은|는|は|が)?\s*(시작|개시|始ま|開始|start\b|starts\b|begins\b|began\b|끝나|종료|終わ|終了|end\b|ends\b|expires\b)/iu
const koreanDayIncomingBranch = /(?:하루(?:의)?\s*흐름|이날|그날|기준일)(?:에서는|에는|의\s*하루\s*흐름에서는)[^.!?。]*?지지(?:에서는|에는)\s*([자축인묘진사오미신유술해])[목화토금수](?:이|가)\s*(?:추가|들어|나타)/u
const koreanPeriodStart = /^(?:일\s*)?부터(?:의|는|\s*(?:이어진|시작하는))?/u
const koreanPeriods = { greatLuck: '대운', yearlyLuck: '(?:연운|세운)', monthlyLuck: '월운', dailyLuck: '(?:일운|하루)' }
const toDate = (year: string, month: string | number, day: string) =>
  `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`

export function publicationFacts(evidence: ReadingEvidence) {
  const display = new Intl.DateTimeFormat(locales[evidence.locale], {
    timeZone: zone, dateStyle: 'long', timeStyle: 'short', hourCycle: 'h23',
  })
  const iso = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' })
  return evidence.reviewOnly ? [] : evidence.scopes.flatMap(scope => {
    if (scope.scope === 'natal' || !scope.publicationPeriod) return []
    const [from, to] = scope.publicationPeriod
    return [{ scopeId: scope.id, scope: scope.scope, pillar: scope.incomingPillar, timeZone: zone,
      startLocalDate: iso.format(new Date(from)), endLocalDateExclusive: iso.format(new Date(to)),
      lastLocalDate: iso.format(new Date(Date.parse(to) - 1)),
      startLocal: display.format(new Date(from)), endLocalExclusive: display.format(new Date(to)),
      startUtcDate: from.slice(0, 10), endUtcDateExclusive: to.slice(0, 10) }]
  })
}

export function contradictsPublicationFacts(text: string, scopeIds: readonly string[],
  facts: ReturnType<typeof publicationFacts>) {
  const cited = facts.filter(fact => scopeIds.includes(fact.scopeId))
  const daily = cited.filter(fact => fact.scope === 'dailyLuck')
  for (const sentence of text.normalize('NFKC').split(/[\n。!?]|(?<=\S)\.\s+/u)) {
    const incoming = sentence.match(koreanDayIncomingBranch)?.[1]
    if (incoming && daily.length === 1 && daily[0].pillar && !/(?:원국|대운|연운|세운|월운)/u.test(sentence)
      && branches[koreanBranches.indexOf(incoming)] !== daily[0].pillar[1]) return true
    const labels = [...sentence.matchAll(dayPillar)].filter(label =>
      !/(?:태어난|출생|원국|出生|生まれた|natal|born on)\s*$/iu.test(sentence.slice(0, label.index)))
    const pillars = [...new Set(labels.map(([, pillar]) =>
      stems.includes(pillar[0]) ? pillar
        : stems[koreanStems.indexOf(pillar[0])] + branches[koreanBranches.indexOf(pillar[1])]))]
    if (daily.length === 1 && daily[0].pillar && pillars.length === 1) {
      if (pillars[0] !== daily[0].pillar) return true
      for (const label of labels) {
        const assertedBranch = sentence.slice(label.index + label[0].length).match(branchClaim)?.[1]
        if (assertedBranch && (branches.includes(assertedBranch) ? assertedBranch :
          branches[koreanBranches.indexOf(assertedBranch)]) !== daily[0].pillar[1]) return true
      }
    }
    const dates = [...Array.from(sentence.matchAll(yearFirst), match =>
      ({ value: toDate(match[1], match[2], match[3]), match })),
    ...Array.from(sentence.matchAll(englishDate), match => ({ value: toDate(match[5],
      englishMonths.findIndex(month => month.toLowerCase() === (match[2] ?? match[3]).toLowerCase()) + 1,
      match[1] ?? match[4]), match }))]
    if (!dates.length && daily.length === 1 && pillars.length === 1) {
      dates.push(...Array.from(sentence.matchAll(monthDay), match => ({ value: toDate('', match[1], match[2]), match })))
    }
    // Korean ranges often name the period after both boundaries. Recognize a
    // UTC rollover only when the asserted start can be attributed to that period.
    if (!/\b(?:UTC|GMT)\b/u.test(sentence)) for (const { value, match } of dates) {
      const suffix = sentence.slice(match.index + match[0].length)
      if (!koreanPeriodStart.test(suffix)) continue
      const rollover = cited.filter(period => period.startUtcDate === value && period.startLocalDate !== value)
      if (rollover.length !== 1 || cited.some(period => period.startLocalDate === value)) continue
      const [period] = rollover
      const periodName = koreanPeriods[period.scope as keyof typeof koreanPeriods]
      if (!periodName) continue
      const namesPeriod = new RegExp(`^\\s*(?:일\\s*)?부터(?:의|는)?\\s*(?:이어진\\s*|시작하는\\s*|다음\\s*|이전\\s*|현재\\s*|[가-힣]{2}\\s*)?${periodName}`, 'u').test(suffix)
      const end = dates.find(date => date.match.index > match.index
        && /^(?:일\s*)?까지/u.test(sentence.slice(date.match.index + date.match[0].length)))
      const matchesRange = end && [period.endLocalDateExclusive, period.endUtcDateExclusive, period.lastLocalDate].includes(end.value)
      if (namesPeriod || matchesRange && (cited.length === 1 || new RegExp(periodName, 'u').test(sentence))) return true
    }
    if (dates.length !== 1 || /(?:이전|이후|전날|다음 날|翌日|前日|before|after|following day|previous day)/iu.test(sentence)) continue
    const scopes = pillars.length === 1 ? daily : cited.filter(fact => {
      if (!fact.pillar) return false
      const [stem, branch] = fact.pillar
      const korean = koreanStems[stems.indexOf(stem)] + koreanBranches[branches.indexOf(branch)]
      return sentence.includes(fact.pillar) || sentence.includes(korean)
    })
    if (scopes.length !== 1) continue
    const [period] = scopes
    const [stem, branch] = period.pillar ?? ''
    const korean = koreanStems[stems.indexOf(stem)] + koreanBranches[branches.indexOf(branch)]
    const labelEnds = pillars.length === 1 ? labels.map(label => label.index + label[0].length)
      : [period.pillar, korean].flatMap(pillar => pillar && sentence.includes(pillar)
        ? [sentence.indexOf(pillar) + pillar.length] : [])
    const boundary = labelEnds.map(end => sentence.slice(end).match(scopeBoundary)?.[1]).find(Boolean)
    const ends = !!boundary && /^(?:끝나|종료|終わ|終了|end|expires)/iu.test(boundary)
    if (!boundary && (period.scope !== 'dailyLuck' || labels.length !== 1)) continue
    const { value, match } = dates[0]
    if (!boundary && labels.length === 1) {
      const dateEnd = match.index + match[0].length
      const label = labels[0]
      const between = dateEnd <= label.index
        ? sentence.slice(dateEnd, label.index)
        : sentence.slice(label.index + label[0].length, match.index)
      // Only an explicit date-to-day identification, not another date mentioned in the same sentence.
      if (!/^\s*(?:일|日)?\s*(?:은|는|이|가|의|は|が|is\s+(?:the\s+)?|falls\s+on\s+)?\s*$/iu.test(between)) continue
    }
    const utc = /\b(?:UTC|GMT)\b|T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z\b/iu.test(sentence)
      && !/\b(?:KST|JST)\b|한국\s*(?:시간|시각)|日本時間/iu.test(sentence)
    const expected = ends ? utc ? period.endUtcDateExclusive : period.endLocalDateExclusive
      : utc ? period.startUtcDate : period.startLocalDate
    const matches = (date: string) => value === (value.startsWith('-') ? date.slice(4) : date)
    if (!matches(expected) && !(ends && !utc && matches(period.lastLocalDate))) return true
  }
  return false
}
