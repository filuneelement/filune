import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'

const directory = 'artifacts/hybrid/offline-review-new-chart'
const baseline = process.argv.includes('--baseline')
const save = (file, value) => writeFile(`${directory}/${file}`, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n')
globalThis.fetch = () => { throw new Error('Offline review attempted a network request') }
const vite = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } })
try {
  const load = path => vite.ssrLoadModule(`/src/${path}.ts`)
  const [{ buildReadingEvidence, scopeEvidence }, { runJudgmentCore }, { prepareReadingRequests, promptVersion },
    { buildResponsesRequest }, { evaluateBirthReading }, { resolveStemRuntime }] = await Promise.all([
    load('lib/reading/hybrid/evidence'), load('lib/judgment/core/luckScope'), load('lib/reading/hybrid/generate'),
    load('server/openAIReading'), load('lib/product/readBirthChart'), load('lib/judgment/core/stems'),
  ])
  const referenceTime = '2026-11-30T00:00:00Z'
  const birth = {
    date: { year: 1985, month: 1, day: 4 }, time: { known: true, value: { hour: 9, minute: 0 } },
    gender: '男性', timeCorrectionMode: 'longitude',
    birthplace: { code: 'KR:Seoul', countryCode: 'KR', region: '서울', city: '서울', displayName: '서울',
      latitude: 37.5665, longitude: 126.978, timezone: 'Asia/Seoul', standardMeridian: 135 },
  }
  const evidence = buildReadingEvidence({ locale: 'ko', referenceTime, birth })
  const { judgment } = evaluateBirthReading(birth, { locale: 'ko', referenceTime })
  const { chart, greatLuck, context, timePolicy } = judgment.canonical
  const pillar = (position, [stem, branch]) => ({
    stem: { id: `${position}:stem`, value: stem }, branch: { id: `${position}:branch`, value: branch },
  })
  const validity = (periodId, from, to) => ({ periodId, from: { kind: 'exact', instant: from }, to: { kind: 'exact', instant: to } })
  const natal = Object.fromEntries(Object.entries({ year: '甲子', month: '丙子', day: '癸卯', time: '丙辰' })
    .map(([position, value]) => [position, pillar(position, value)]))
  const luck = [
    ['greatLuck', '辛巳', '2020-01-01T00:00:00Z', '2030-01-01T00:00:00Z'],
    ['yearlyLuck', '丙午', '2026-02-04T00:00:00Z', '2027-02-04T00:00:00Z'],
    ['monthlyLuck', '己亥', '2026-11-07T00:00:00Z', '2026-12-07T00:00:00Z'],
    ['dailyLuck', '戊申', '2026-11-29T15:00:00Z', '2026-11-30T15:00:00Z'],
  ].map(([scope, value, start, end]) => ({ scope, pillar: pillar(scope, value), validity: validity(scope, start, end) }))
  const scenario = {
    executionId: 'new-chart-specified', natal, natalCombinations: [], stemReachPolicy: 'intervening-control-v1',
    referenceTime, natalValidity: validity('specified natal', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z'), luck,
  }
  const specified = runJudgmentCore(scenario).map(snapshot => scopeEvidence(snapshot, '癸', '男性'))
  const result = { birth, referenceTime, chart, greatLuck, context, timePolicy, calendarScopes: evidence.scopes,
    specified: { timing: 'Synthetic validity intervals for structural inspection only', scopes: specified } }
  await mkdir(directory, { recursive: true })
  if (baseline) {
    await save('07-judgment-before-after.json', { before: result })
  } else {
    const { before } = JSON.parse(await readFile(`${directory}/07-judgment-before-after.json`, 'utf8'))
    assert.deepEqual(chart, before.chart)
    assert.deepEqual(greatLuck, before.greatLuck)
    const natalScope = evidence.scopes.find(scope => scope.scope === 'natal')
    const evaluated = kind => evidence.scopes.find(scope => scope.scope === kind && scope.placement === 'current')
    const great = evaluated('greatLuck')
    const annual = evaluated('yearlyLuck')
    const month = evaluated('monthlyLuck')
    const day = evaluated('dailyLuck')
    const wealthAt = (scope, position) => scope.stemParticipants.find(stem => stem.position === position)
    assert.equal(wealthAt(natalScope, 'time').rootState, 'absent')
    assert.equal(wealthAt(great, 'month').currentFunction, 'inactive')
    assert.equal(wealthAt(great, 'time').rootState, 'present')
    assert.notEqual(wealthAt(great, 'time').currentFunction, 'inactive')
    assert.equal(wealthAt(annual, 'month').currentFunction, 'inactive')
    assert.ok(great.structuralInterpretation.rootedBranchEarning.length)
    assert.ok(annual.structuralInterpretation.rootedBranchEarning.length)
    assert.ok(annual.branchRelationEffects.some(effect => effect.clashBasis?.reinforcementRefs.length
      && effect.clashBasis.damage === 'unresolved' && effect.clashBasis.movement === 'possible'))
    assert.ok(month.structuralInterpretation.stoppedCombinations.some(event => event.formula === 'HurtingOfficerCombinesKilling'))
    assert.ok(day.formationFacts.some(fact => fact.kind === 'three' && fact.elementStem === '壬'))
    assert.ok(evidence.interpretationKnowledge.applied.some(note => note.scopeId === great.id && note.subject === 'economic_activity_delay'))
    const priorityFixture = [
      { id: 'time', position: 'time', scope: 'natal', stem: '丙' },
      { id: 'month', position: 'month', scope: 'natal', stem: '丙' },
      { id: 'year', position: 'year', scope: 'natal', stem: '丙' },
      { id: 'incoming', position: 'luck', scope: 'greatLuck', stem: '辛' },
    ]
    for (const [omitted, expected] of [[[], 'year'], [['year'], 'month'], [['month', 'year'], 'time']]) {
      const resolution = resolveStemRuntime('greatLuck', priorityFixture.filter(stem => !omitted.includes(stem.id)), new Map())
      assert.deepEqual(resolution.combinations.map(combination => combination.participants), [['incoming', expected]])
    }
    const requests = prepareReadingRequests(evidence)
    const draft = buildResponsesRequest('gpt-6.2-sol', ...requests.draft())
    const parameters = JSON.parse(draft.body)
    const wireInput = JSON.parse(parameters.input)
    delete parameters.input
    const raw = JSON.parse(requests.draft()[2])
    const referenceDictionary = Object.create(null)
    function collect(wire, original) {
      if (wire && typeof wire === 'object') {
        for (const key of Object.keys(wire)) collect(wire[key], original[key])
      } else if (typeof wire === 'string' && wire !== original) {
        referenceDictionary[wire] = original
      } else assert.equal(wire, original)
    }
    collect(wireInput, raw)
    assert.deepEqual(JSON.parse(JSON.stringify(wireInput), (_, value) =>
      typeof value === 'string' ? referenceDictionary[value] ?? value : value), raw)
    assert.deepEqual(draft.expand(), raw)
    const review = JSON.parse(buildResponsesRequest('gpt-6.2-sol', ...requests.review({ greeting: '', chapters: [] })).body)
    await save('01-lune-prompt.md', ['# 실제 유료 경로의 루네 프롬프트', parameters.instructions,
      '```json\n' + JSON.stringify(parameters.text, null, 2) + '\n```', review.instructions,
      '```json\n' + JSON.stringify(review.text, null, 2) + '\n```'].join('\n\n'))
    await save('02-reading-evidence.json', { promptVersion, initialRequestParameters: parameters,
      initialRequestBodyBytes: draft.bytes, wireInput, referenceDictionary, specified: result.specified })
    await save('07-judgment-before-after.json', { before, after: result })
    const ranges = [[243,244], [1075,1079], [1420,1426], [1745,1745], [1872,1873], [2032,2036],
      [2128,2131], [2147,2149], [2185,2188], [2200,2200], [2211,2213], [2280,2281], [2322,2323], [3130,3130]]
    const source = (await readFile('src/docs/source/primary/07-사주풀이예시.md', 'utf8')).split(/\r?\n/u)
    const knowledge = evidence.interpretationKnowledge
    await save('04-expert-knowledge.md', ['# 전문가 판단 근거', '## 검토용 원문 07',
      ...ranges.map(([from, to]) => `### L${from}–${to}\n\n${source.slice(from - 1, to).join('\n')}`),
      '## 실제 요청의 적용 해석', ...knowledge.applied.map(note => `- ${note.subject} / ${note.sources.join(', ')}\n  ${note.meaning}`),
    ].join('\n\n') + '\n')
    await save('05-knowledge-coverage-report.md', ['# Evidence 및 출처 범위',
      `실제 유료 요청 본문 ${draft.bytes}바이트. 압축 참조 ${Object.keys(referenceDictionary).length}개를 원본과 대조했다. 외부 호출 0회.`,
      `출처 인용문 ${knowledge.sourcePassages.length}개, 적용 해석 ${knowledge.applied.length}개, Outcome ${evidence.outcomes.length}개, 인용 가능 ID ${raw.eligibleCitationIds.length}개.`,
      '04의 검토용 전체 발췌와 02의 실제 요청 인용문은 각각 해당 용도로 사용한다. 지정 명식의 합성 기간은 요청 본문에 포함하지 않았다.',
      '모형의 실제 문장 품질, 확정 소득·귀속, 확인된 고객 목표가 없는 시기의 개별 성취는 별도 평가 대상이다.',
    ].join('\n\n') + '\n')
    function describe(scope) {
      const stem = id => scope.stemParticipants.find(item => item.id === id)
      const label = id => {
        const item = stem(id) ?? scope.branchContexts.find(item => item.id === id)
        return item ? `${item.position ?? item.scope} ${item.stem ?? item.branch}` : id
      }
      const list = entries => entries.join(' / ') || '기록 없음'
      return [
        `### ${scope.incomingPillar ?? '원국'} · ${scope.scope} · ${scope.placement ?? '지정'}`,
        `- 기간 ${scope.publicationPeriod?.join(' ~ ') ?? '아래 원본 JSON의 validity 참조'}. 성패(천간·지지·종합) ${['stem', 'branch', 'overall'].map(axis => scope.structuralSuccess[axis].grade ?? scope.structuralSuccess[axis].reasonCodes.join(', ')).join(' / ')}.`,
        `- 격 ${scope.patternContext.branchPattern}. 용신·상신 및 기타 역할 ${list(scope.roleDecisions.map(role => `${role.role} ${label(role.entityId)} ${role.current?.currentFunction ?? '미확정'}`))}. 병 ${scope.byeongStatus}. 구응 ${scope.guEungStatus}. 감당력 ${scope.capacityBasis?.adequacy}.`,
        `- 개별 천간과 뿌리 ${list(scope.stemParticipants.map(item => `${label(item.id)} ${item.tenGod} ${item.rootState} ${item.currentFunction}`))}.`,
        `- 천간 관계와 기능 ${list(scope.stemFacts.map(fact => { const actual = scope.actualFunctions.find(item => item.relationFactId === fact.id); return `${label(fact.source.id)} → ${label(fact.target.id)} ${fact.action} ${actual?.function ?? '미확정'} ${actual?.structuralEffect?.blockedBy?.kind ?? ''}` }))}.`,
        `- 천간합 적용 ${list(scope.combinationDecisions.map(item => `${label(item.sourceId)} · ${label(item.targetId)} ${item.application?.effect ?? item.state}`))}.`,
        `- 지지 생조 도달 ${list(scope.branchFlow.confirmedRoutes.map(route => route.participants.map(label).join(' → ')))}.`,
        `- 지지의 확인된 극제 ${list((scope.branchDamage.mainActions ?? []).filter(edge => edge.confirmed).map(edge => `${label(edge.source.id)} → ${label(edge.target.id)}`))}.`,
        `- 지지 합국 ${list(scope.formationFacts.map(fact => `${fact.kind} ${fact.participants.map(label).join('·')} ${fact.elementStem ?? ''}`))}.`,
        `- 형충파해와 보호 ${list(scope.branchRelationEffects.map(effect => { const fact = scope.branchFacts.find(item => item.id === effect.relationId); return `${fact?.kind} ${effect.participants.map(label).join('·')} ${effect.effect}` }))}.`,
        `- 실제 손상 경로 ${list(scope.damagePaths.map(path => `${label(path.sourceEntityId)} → ${label(path.targetEntityId)} ${path.damagedFunction} ${path.state}`))}.`,
        `- 궁성과 육친 후보 ${list(scope.palace.map(item => `${label(item.id)} ${item.tenGod} ${item.palaceState?.state ?? ''} ${item.kinshipCandidates.join('·')}`))}.`,
        `- 운의 목표 후보 ${list(scope.periodIntent?.generalCandidates.flatMap(item => item.possibleMotives) ?? [])}. 확인된 목표별 평가 ${scope.periodIntent?.goalAssessments?.length ?? 0}개.`,
        ...knowledge.applied.filter(note => note.scopeId === scope.id).map(note => `- ${note.meaning}`),
      ].join('\n')
    }
    await save('03-judgment-review.md', ['# 새 명식 통합 판단',
      `기준 시각 ${referenceTime} (서울 09:00). 출생 입력 1985-01-04 서울 09:00, 경도 보정 적용. 현재 대운 개시 ${greatLuck.value.cards[greatLuck.value.currentIndex].startInstant}. 적용 시각과 보정 상세는 07의 timePolicy에 기록했다.`,
      '## 일반 유료 경로', ...result.calendarScopes.map(describe),
      '## 지정 명식 별도 구조 검토', '아래 기간은 합성 검증 구간이다. 실제 전환 시각은 위 유료 경로를 따른다.', ...specified.map(describe),
      '## 반사실적 己月 검토',
      '甲己가 없었다고 가정하면 子·辰의 수근과 월건록은 癸의 버팀 근거다. 己의 독립 극제와 남은 재의 생조는 실제 부담을 판단할 변수다. 甲·卯의 작용도 다시 검토해야 하므로 감당 또는 제살의 확정 결과를 이 가정에 부여하지 않았다. 실제 경로는 甲己 정지, 독립 생재 및 극제의 중단 여부를 각각 기록한다.',
      '## 현실 영역', ...evidence.outcomes.map(outcome => `- ${outcome.domain} / ${outcome.semanticType} / ${outcome.certainty}`),
    ].join('\n\n') + '\n')
  }
  for (const [kind, scopes] of [['calendar', result.calendarScopes], ['specified', specified]]) {
    console.log(kind, scopes.map(scope => [scope.placement ?? scope.scope, scope.incomingPillar,
      scope.structuralSuccess.stem.reasonCodes, scope.structuralSuccess.branch.reasonCodes]))
  }
} finally {
  await vite.close()
}
