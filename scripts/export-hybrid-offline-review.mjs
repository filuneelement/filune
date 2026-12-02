import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'

globalThis.fetch = () => { throw new Error('Offline review cannot make network requests') }
const production = process.argv.includes('--production')
const folder = production ? 'artifacts/hybrid/offline-review-production' : 'artifacts/hybrid/offline-review-v2'
const source = 'artifacts/hybrid/1985-specified.review-evidence.json'
const read = async path => JSON.parse(await readFile(path, 'utf8'))
const json = data => JSON.stringify(data, null, 2)
const vite = await createServer({ appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false } })
try {
  const [{ prepareReadingRequests, promptVersion, validateManuscript }, { buildResponsesRequest }, { interpretationKnowledge },
    { buildReadingEvidence }, { personalityPassageRefs }, { DAY_PILLAR_PROFILES }] = await Promise.all([
    vite.ssrLoadModule('/src/lib/reading/hybrid/generate.ts'), vite.ssrLoadModule('/src/server/openAIReading.ts'),
    vite.ssrLoadModule('/src/lib/reading/hybrid/interpretationKnowledge.ts'),
    vite.ssrLoadModule('/src/lib/reading/hybrid/evidence.ts'),
    vite.ssrLoadModule('/src/lib/reading/hybrid/sourcePassages.ts'),
    vite.ssrLoadModule('/src/lib/personality/knowledge/dayPillarProfiles.ts'),
  ])
  const evidence = production ? buildReadingEvidence({ locale: 'ko', referenceTime: '2026-11-30T00:00:00Z',
    birth: { date: { year: 1985, month: 1, day: 22 }, time: { known: true, value: { hour: 14, minute: 22 } },
      gender: '女性', timeCorrectionMode: 'none' } }) : await read(source)
  const previous = await read(`artifacts/hybrid/${production ? 'offline-review-v2' : 'offline-review'}/02-reading-evidence.json`)
  const baseline = JSON.parse(JSON.stringify(previous.wireInput), (_, value) =>
    typeof value === 'string' && Object.hasOwn(previous.referenceDictionary, value) ? previous.referenceDictionary[value] : value)
  if (!production) assert.deepEqual(evidence.scopes, baseline.evidence.scopes)
  const sourceCoverage = Object.values(DAY_PILLAR_PROFILES).filter(profile =>
    personalityPassageRefs(profile.dayStem, profile.pillar, []).dayPillar.length).length
  if (production) {
    assert.equal(sourceCoverage, 60)
    assert.deepEqual(evidence.scopes.filter(scope => scope.scope === 'greatLuck').map(scope => scope.placement).sort(),
      ['current', 'next', 'previous'])
    assert.ok(evidence.natalJudgments && evidence.semanticUnits.length && evidence.factIndex.length)
    assert.ok(evidence.scopes.filter(scope => scope.scope === 'yearlyLuck' || scope.scope === 'monthlyLuck' || scope.scope === 'dailyLuck')
      .every(scope => scope.periodIntent?.generalCandidates.length))
  }
  evidence.interpretationKnowledge = interpretationKnowledge(evidence)
  const palaceNote = evidence.interpretationKnowledge.applied.find(note => note.subject === 'kinship')
  assert.ok(palaceNote)
  const fixture = { greeting: 'Offline check', chapters: Array.from({ length: 7 }, (_, index) => ({
    id: index + 1, subtitle: 'Fixture', paragraphs: [{ text: `Offline fixture ${index + 1}`,
      evidenceIds: [palaceNote.id, palaceNote.basisIds[0]], conditional: true, direction: 'undetermined',
      palaceAndKinshipIds: [], periodScopeIds: [] }],
  })) }
  assert.equal(validateManuscript(fixture, evidence), true)
  fixture.chapters[0].paragraphs[0].evidenceIds.pop()
  assert.equal(validateManuscript(fixture, evidence), false)
  const requests = prepareReadingRequests(evidence)
  const model = 'gpt-6.2-sol'
  const draft = buildResponsesRequest(model, ...requests.draft())
  const review = JSON.parse(buildResponsesRequest(model, ...requests.review({ greeting: '', chapters: [] })).body)
  const parameters = JSON.parse(draft.body)
  const wireInput = JSON.parse(parameters.input)
  delete parameters.input
  const raw = JSON.parse(requests.draft()[2])
  const referenceDictionary = Object.create(null)
  function mapReferences(wire, original) {
    if (wire && typeof wire === 'object') {
      for (const key of Object.keys(wire)) mapReferences(wire[key], original[key])
    } else if (typeof wire === 'string' && wire !== original) {
      assert.equal(typeof original, 'string')
      if (Object.hasOwn(referenceDictionary, wire)) assert.equal(referenceDictionary[wire], original)
      referenceDictionary[wire] = original
    } else assert.equal(wire, original)
  }
  mapReferences(wireInput, raw)
  assert.deepEqual(JSON.parse(JSON.stringify(wireInput), (_, value) =>
    typeof value === 'string' && Object.hasOwn(referenceDictionary, value) ? referenceDictionary[value] : value), raw)
  assert.deepEqual(draft.expand(), raw)
  const fence = (type, content) => ['```' + type, content, '```'].join('\n')
  await mkdir(folder, { recursive: true })
  const write = (file, value) => writeFile(`${folder}/${file}`, value + '\n')
  const knowledge = evidence.interpretationKnowledge
  const facts = evidence.personality.natal.facts
  const groups = { day_stem: '일간', day_pillar: '일주', ten_god: '십성' }
  const notes = [...knowledge.contextualSourceNotes, ...knowledge.applied]
  const count = subject => knowledge.applied.filter(note => note.subject === subject).length
  const period = scope => scope.scope === 'natal' ? '원국 평가용 내부 구간' : scope.publicationPeriod?.join(' ~ ') ?? '발행 기간 미확정'
  const grade = value => ({ 不利優勢: '불리우세', 有利優勢: '유리우세', 成: '성', 敗: '패' })[value] ?? '미확정'
  const summary = [
    '# 일반 유료 경로 판단 검토', '',
    '여성, 양력 1985년 1월 22일, 14:22, 시간 보정 none, 기준일 2026-11-30. 14:22는 테스트 입력이다.',
    '', `계산된 사주 ${['year', 'month', 'day', 'time'].map(position => evidence.chart.pillars[position].value?.ganZhi ?? '미확정').join(' / ')}`,
    '', '| 범위 | 위치 | 계산 간지 | 발행 적용 기간(UTC) | 천간·지지·종합 | 병·구응 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...evidence.scopes.map(scope => `| ${scope.scope} | ${scope.placement} | ${scope.incomingPillar ?? '—'} | ${period(scope)} | ${['stem', 'branch', 'overall'].map(axis => grade(scope.structuralSuccess[axis].grade)).join('·')} | ${scope.byeongStatus}·${scope.guEungStatus} |`),
    '', '## 역할과 궁성', '',
    ...evidence.scopes.map(scope => `- ${scope.incomingPillar ?? '원국'}의 투출 용신 ${scope.patternContext.effectiveManifestedYongShen.map(role => role.stem).join(', ') || '확인된 항목 없음'}. 궁성 ${scope.palace.map(palace => [palace.position, palace.branch, palace.tenGod, palace.palaceState?.state, palace.kinshipCandidates.join(', ')].filter(Boolean).join(' ')).join(' / ')}. 감당력 ${scope.capacityBasis?.adequacy ?? '미확정'}.`),
    '', '원국의 배우자궁 酉와 천간 배우자성 후보 丁은 서로 다른 근거다. 子丑 육합, 丑酉 반합, 완화된 丑未 충을 확인했다. 이전·현재·다음 대운을 포함한 각 계층의 보호·손상 항목은 요청에 유지했다.',
    '', '## 목표 후보와 실제 Outcome', '',
    ...evidence.scopes.flatMap(scope => scope.periodIntent ? [`- ${scope.incomingPillar}의 일반 후보 ${scope.periodIntent.generalCandidates.map(candidate => candidate.possibleMotives.join('·')).join(' / ')}. 구체 후보 ${scope.periodIntent.candidates.length}개, 목표별 평가 ${scope.periodIntent.goalAssessments.length}개.`] : []),
    '', `고객 확인 목표 ${evidence.confirmedCustomerGoals.length}개. Outcome ${evidence.outcomes.length}개, 승인 해석 ${evidence.approvedMeanings.length}개.`, '',
    ...Object.entries(Object.groupBy(evidence.outcomes, item => item.domain)).map(([domain, items]) =>
      `- ${domain} ${items.length}개: ${[...new Set(items.map(item => item.semanticType))].join(', ')}`),
    '', '보호·손상, 성과 귀속과 반대 작용의 개별 근거는 JSON에서 확인할 수 있다. 출력은 테스트 생시에 따른 계산 결과다.',
  ].join('\n')
  await Promise.all([
    write('01-lune-prompt.md', ['# 루네 작성·의미 검증 지침', '## 작성 지침', fence('text', parameters.instructions),
      '## 출력 스키마', fence('json', json(parameters.text)), '## 의미 검증 지침', fence('text', review.instructions),
      '## 의미 검증 스키마', fence('json', json(review.text))].join('\n\n')),
    write('02-reading-evidence.json', json({ promptVersion, initialRequestParameters: parameters,
      initialRequestBodyBytes: draft.bytes, wireInput, referenceDictionary })),
    write('03-judgment-review.md', production ? summary : (await readFile('artifacts/hybrid/offline-review/03-judgment-review.md', 'utf8')).trim()
      .replace('전문가 원문 발췌나 결정론적 Renderer 문장은 이 요청에 포함되지 않는다.',
        'v2는 별도 해석 지식과 일주 원문 발췌를 추가했다. 오프라인 검증에서 원국과 각 운의 판단 객체가 v1과 깊은 동등성을 유지하는 것을 확인했다.')),
    write('04-expert-knowledge.md', ['# 실제 요청에 포함된 해석 지식', '아래 해석은 전달한 근거에 설명 문맥을 보탠다. 확정 판단과 운별 성패는 판정 요약에 있다.',
      ...Object.entries(groups).map(([key, label]) => [`## ${label}`, ...facts.filter(fact => fact.sourceType === key)
        .map(fact => `- ${fact.trait} (${fact.status}, ${fact.provenanceIds.join(', ')})`)].join('\n\n')),
      '## 전문가 출처 및 적용 범위', ...notes.map(note => [`### ${note.subject}`, note.meaning,
        'sources' in note ? note.sources.join(', ') : '', ...('excerpts' in note ? note.excerpts.map(line => '> ' + line) : []),
        ...('basisIds' in note ? [`판단 연결 ID ${note.basisIds.length}개. 전체 ID는 근거 JSON 참조.`] : [])].join('\n\n')),
      '## 직접 연결된 원자료', ...knowledge.sourcePassages.map(passage => [`### ${passage.id}`, passage.applicability, passage.text].join('\n\n')),
      '## 운의 목적과 결과', knowledge.periodMethod.meaning, knowledge.periodMethod.sources.join(', '),
      ...evidence.scopes.flatMap(scope => (scope.periodIntent?.generalCandidates ?? []).map(candidate =>
        `- ${scope.incomingPillar} ${candidate.axis} ${candidate.tenGod} — ${candidate.possibleMotives.join('·')} (${candidate.sources.join(', ')})`))].join('\n\n')),
    write('05-knowledge-coverage-report.md', [
      '# 근거 연결 전후 검토', production ? '일반 유료 경로와 v2 지정 시나리오를 비교했다. API 호출은 0회다.' : '판단 객체는 v1과 일치한다. 원고 생성 API 호출은 0회다.', '',
      `| 항목 | 이전 | ${production ? '일반 유료 경로' : 'v2'} |`, '| --- | ---: | ---: |',
      ...Object.entries(groups).map(([key, title]) => {
        const total = facts.filter(fact => fact.sourceType === key).length
        return `| ${title} 성격 사실 | ${baseline.evidence.personality.natal.facts.filter(fact => fact.sourceType === key).length} | ${total} |`
      }),
      `| 일주 원문 발췌 | ${baseline.evidence.interpretationKnowledge?.contextualSourceNotes?.flatMap(note => note.excerpts).length ?? 0} | ${knowledge.personalitySources.dayPillar.length} |`,
      ...[['kinship', '궁성·육친 해석 연결'], ['work_and_responsibility', '문제 해결·직업 경로'], ['wealth_and_work', '재물 추구와 부담']]
        .map(([subject, label]) => `| ${label} | ${baseline.evidence.interpretationKnowledge?.applied.filter(note => note.subject === subject).length ?? 0} | ${count(subject)} |`),
      `| 운의 일반 욕구 후보 | 0 | ${evidence.scopes.reduce((total, scope) => total + (scope.periodIntent?.generalCandidates?.length ?? 0), 0)} |`,
      `| natalJudgments 포함 | ${baseline.evidence.natalJudgments ? '예' : '아니오'} | ${evidence.natalJudgments ? '예' : '아니오'} |`,
      ...['approvedMeanings', 'outcomes', 'wealthAttribution'].map(key => `| ${key} | ${baseline.evidence[key].length} | ${evidence[key].length} |`),
      ...['eventTiming', 'semanticUnits', 'factIndex'].map(key => `| ${key} | ${baseline.evidence[key]?.length ?? 0} | ${raw.evidence[key]?.length ?? 0} |`),
      `| 직접 연결 원문 | ${baseline.evidence.interpretationKnowledge?.sourcePassages?.length
        ?? baseline.evidence.interpretationKnowledge?.contextualSourceNotes?.flatMap(note => note.excerpts).length ?? 0} | ${knowledge.sourcePassages.length} |`,
      `| 인용 가능 ID | ${baseline.eligibleCitationIds.length} | ${raw.eligibleCitationIds.length} |`,
      `| 첫 초안 HTTP 본문 바이트 | ${previous.initialRequestBodyBytes} | ${draft.bytes} |`,
      '', '지정 검증기는 달력 시각을 임의로 확정하지 않으므로 달력 기반 Outcome과 기존 approvedMeanings를 이식하지 않는다. 현재 역할과 경로가 확인된 경우 별도의 해석 지식이 연결된다. 목표별 성취, 금전의 발생·유지, 공로 귀속, 가족 사건은 미확정이다.',
      ...(production ? ['', '일반 유료 경로의 eventTiming은 별도 이벤트 맥락이 입력되지 않아 비어 있다. 재물 Outcome은 부담 경로를 다루며, 실제 획득·유지 또는 귀속의 Outcome이 아니다. 직업상 해결 경로는 해석 지식에 있고, 구체적인 직업 성취 Outcome은 없다.'] : []),
      '', `전체 60일주의 공통 선택 경로를 사용한다. 검토 범위를 통과한 일주 원문이 있는 항목은 ${sourceCoverage}/60이다. 한국어 발행 최소 기준은 8,000자, 집필 품질 목표는 약 11,500자다.`,
      '', '분량·일관성과 독자 경험은 실제 오프라인 원고를 읽고 검토해야 한다. 토큰과 청구 비용은 미측정이다.',
    ].join('\n')),
  ])
  console.log(folder, draft.bytes)
} finally {
  await vite.close()
}
