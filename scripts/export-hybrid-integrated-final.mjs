import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'

const directory = 'artifacts/hybrid/offline-review-integrated-final'
const baseline = process.argv.includes('--baseline')
globalThis.fetch = () => { throw new Error('Offline review attempted a network request') }
const vite = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } })
const load = name => vite.ssrLoadModule('/src/' + name + '.ts')
const json = value => JSON.stringify(value, null, 2)
const write = (path, contents) => writeFile(directory + '/' + path, contents + '\n')
const compare = evidence => ({
  chart: evidence.chart.pillars,
  personality: evidence.personality.natal?.tenGodStates,
  refinement: evidence.personality.refinement,
  scopes: evidence.scopes.map(s => ({
    scope: s.scope, placement: s.placement, pillar: s.incomingPillar, success: s.structuralSuccess,
    capacity: s.capacityBasis, roles: s.roleDecisions, roots: s.rootStates,
    family: s.structuralInterpretation.family, palace: s.palace,
    formationFunctions: s.structuralInterpretation.formationFunctions,
    flowReceivers: s.structuralInterpretation.flowReceivers,
  })),
})
try {
  const [{ buildReadingEvidence }, { prepareReadingRequests, promptVersion }, { buildResponsesRequest },
    { runJudgmentCore }, { personalityPassageRefs }, { DAY_PILLAR_PROFILES }] = await Promise.all([
    load('lib/reading/hybrid/evidence'), load('lib/reading/hybrid/generate'), load('server/openAIReading'),
    load('lib/judgment/core/luckScope'), load('lib/reading/hybrid/sourcePassages'), load('lib/personality/knowledge/dayPillarProfiles'),
  ])
  const fixtures = JSON.parse(await readFile(new URL('./fixtures/byeong-judgment-inputs.json', import.meta.url), 'utf8'))
  assert.equal(Object.keys(DAY_PILLAR_PROFILES).length, 60)
  for (const [pillar, profile] of Object.entries(DAY_PILLAR_PROFILES)) {
    assert.equal(profile.pillar, pillar)
    assert.ok(personalityPassageRefs(pillar[0], pillar, []).dayPillar.length, pillar)
  }
  for (const id of ['1985-female', '1985-male', 'CS-005', 'CS-126', 'CS-127']) {
    const male = id === '1985-male'
    const referenceTime = id.startsWith('1985-') ? '2026-11-30T00:00:00Z' : id === 'CS-126' ? '2027-07-15T00:00:00Z' : '2027-01-15T00:00:00Z'
    const fixture = male ? { date: { year: 1985, month: 1, day: 4 }, time: { hour: 9, minute: 0 } }
      : id === '1985-female' ? { date: { year: 1985, month: 1, day: 22 }, time: { hour: 14, minute: 22 } } : fixtures[id]
    const birth = { date: fixture.date, time: { known: true, value: fixture.time }, gender: male ? '男性' : '女性',
      timeCorrectionMode: male ? 'longitude' : 'none',
      ...(male && { birthplace: { code: 'KR:Seoul', countryCode: 'KR', region: '서울', city: '서울', displayName: '서울',
        latitude: 37.5665, longitude: 126.978, timezone: 'Asia/Seoul', standardMeridian: 135 } }) }
    const evidence = buildReadingEvidence({ locale: 'ko', referenceTime, birth })
    const after = compare(evidence)
    const path = id + '/before-after.json'
    await mkdir(directory + '/' + id, { recursive: true })
    if (baseline) {
      await write(path, json({ before: after }))
      continue
    }
    const { before } = JSON.parse(await readFile(directory + '/' + path, 'utf8'))
    assert.deepEqual(after.chart, before.chart)
    assert.equal(Object.keys(evidence.primaryKinship).length, 10)
    assert.equal(evidence.personality.refinement.tenGods.length, 10)
    assert.ok(evidence.scopes.some(scope => scope.childhood && scope.publicationPeriod))
    await write(path, json({ before, after }))
    const requests = prepareReadingRequests(evidence)
    const draft = buildResponsesRequest('gpt-6.2-sol', ...requests.draft())
    const reviewRequest = buildResponsesRequest('gpt-6.2-sol', ...requests.review({ greeting: '', chapters: [] }))
    assert.ok(draft.bytes <= 2_000_000 && reviewRequest.bytes <= 2_000_000, id + ' request body')
    const parameters = JSON.parse(draft.body)
    const wireInput = JSON.parse(parameters.input)
    delete parameters.input
    const original = JSON.parse(requests.draft()[2])
    const referenceDictionary = Object.create(null)
    function collect(packed, unpacked) {
      if (packed && typeof packed === 'object') {
        for (const key of Object.keys(packed)) collect(packed[key], unpacked[key])
      } else if (typeof packed === 'string' && packed !== unpacked) {
        if (Object.hasOwn(referenceDictionary, packed)) assert.equal(referenceDictionary[packed], unpacked)
        referenceDictionary[packed] = unpacked
      } else assert.equal(packed, unpacked)
    }
    collect(wireInput, original)
    assert.deepEqual(JSON.parse(JSON.stringify(wireInput), (_, v) => typeof v === 'string' ? referenceDictionary[v] ?? v : v), original)
    assert.deepEqual(draft.expand(), original)
    await write(id + '/reading-evidence.json', json({ promptVersion, initialRequestBodyBytes: draft.bytes,
      reviewRequestBodyBytesWithEmptyManuscript: reviewRequest.bytes, parameters, wireInput, referenceDictionary }))
    const knowledge = evidence.interpretationKnowledge
    const natalScope = evidence.scopes.find(scope => scope.scope === 'natal')
    if (male) {
      assert.ok(natalScope.stemParticipants.some(stem => stem.position === 'month' && stem.rootState === 'absent' && stem.kinshipCandidates.includes('father')))
      assert.ok(evidence.personality.refinement.tenGods.some(item => item.tenGod === '正財' && item.channel === 'visible_with_limits'))
      assert.ok(evidence.personality.refinement.tenGods.some(item => item.tenGod === '正印' && item.occurrence === 'absent'))
      assert.ok(evidence.scopes.some(scope => scope.incomingPillar === '辛巳' && scope.structuralInterpretation.rootedBranchEarning.length))
      assert.ok(evidence.scopes.some(scope => scope.incomingPillar === '戊申' && scope.structuralInterpretation.formationFunctions
        .some(item => item.functionalChange === 'officer_participates_in_peer_strength')))
      await write(id + '/offline-controls.json', json(checkOfflineControls(runJudgmentCore, referenceTime)))
      const review = JSON.parse(reviewRequest.body)
      await write('01-lune-prompt.md', ['# 루네 작성·의미 검증', parameters.instructions, json(parameters.text), review.instructions, json(review.text)].join('\n\n'))
    }
    await write(id + '/judgment-review.md', [
      '# ' + id, '기준 시각 ' + evidence.referenceTime,
      '## 판단', ...evidence.scopes.map(s => `- ${s.scope} ${s.placement} ${s.incomingPillar ?? ''} / 감당력 ${s.capacityBasis?.adequacy ?? '미확정'} / 성패 ${s.structuralSuccess.overall.grade ?? '미확정'}`),
      '## 일주와 십성 발현', `- ${evidence.personality.natal.dayPillar}`,
      ...evidence.personality.refinement.tenGods.map(item => `- ${item.tenGod} / ${item.occurrence} / ${item.channel}`),
      '## 궁성과 넓은 육친 후보',
      ...natalScope.palace.map(item => `- ${item.position} ${item.branch} ${item.tenGod ?? ''} / ${item.palaceState?.state ?? '미확정'} / ${item.kinshipCandidates.join(', ')}`),
      ...natalScope.stemParticipants.filter(stem => stem.kinshipCandidates.length).map(stem =>
        `- ${stem.position} ${stem.stem} ${stem.tenGod} / ${stem.rootState} / ${stem.currentFunction} / ${stem.kinshipCandidates.join(', ')}`),
      '## 전문가 해석', ...knowledge.applied.map(note => `- ${note.subject} / ${note.sources.join(', ')}\n  ${note.meaning}`),
      `초안 요청 ${draft.bytes}바이트, 빈 원고 기준 의미 검증 요청 ${reviewRequest.bytes}바이트, 복원 확인 ${Object.keys(referenceDictionary).length}개, 외부 호출 0회.`,
    ].join('\n\n'))
    console.log(id, draft.bytes, Object.keys(referenceDictionary).length)
  }
} finally {
  await vite.close()
}

function checkOfflineControls(runJudgmentCore, referenceTime) {
  const pillar = (id, [stem, branch]) => ({ stem: { id: id + ':stem', value: stem }, branch: { id: id + ':branch', value: branch } })
  const validity = (periodId, from, to) => ({ periodId, from: { kind: 'exact', instant: from }, to: { kind: 'exact', instant: to } })
  const input = (chart, periods) => ({
    executionId: 'offline-structural-counterfactual', referenceTime, natalCombinations: [], stemReachPolicy: 'intervening-control-v1',
    natal: Object.fromEntries(['year', 'month', 'day', 'time'].map((position, index) => [position, pillar(position, chart[index])])),
    natalValidity: validity('review', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z'),
    luck: periods.map(([scope, value, from, to]) => ({ scope, pillar: pillar(scope, value), validity: validity(scope, from, to) })),
  })
  const scenario = input(['甲子', '丙子', '癸卯', '丙辰'], [
    ['greatLuck', '辛巳', '2025-06-21T00:00:00Z', '2035-06-21T00:00:00Z'],
    ['yearlyLuck', '丙午', '2026-02-03T20:01:54.541Z', '2027-02-04T01:46:24.431Z'],
    ['monthlyLuck', '己亥', '2026-11-07T09:52:33.362Z', '2026-12-07T02:52:47.191Z'],
  ])
  const actual = runJudgmentCore(scenario).at(-1)
  const hypothetical = runJudgmentCore({ ...scenario, excludedLuckCombinationPairs: [['year:stem', 'monthlyLuck:stem']] }).at(-1)
  assert.ok(!actual.capacityBasis.domains.some(item => item.domain === 'killing'))
  assert.ok(hypothetical.capacityBasis.domains.some(item => item.domain === 'killing'))
  const adverse = runJudgmentCore(input(['丁卯', '癸卯', '乙卯', '癸未'], [
    ['greatLuck', '庚子', '2025-01-01T00:00:00Z', '2035-01-01T00:00:00Z'],
  ]))
  const harmfulResource = snapshot => snapshot.rootStates.find(item => item.entityId === 'month:stem')
  assert.equal(harmfulResource(adverse[0]).state, 'absent')
  assert.ok(['present', 'strengthened'].includes(harmfulResource(adverse[1]).state))
  const control = adverse.map(snapshot => snapshot.stemFacts.filter(fact => fact.source.id === 'month:stem'
    && fact.target.id === 'year:stem' && fact.action === 'control')
    .map(fact => snapshot.actualFunctions.find(item => item.relationFactId === fact.id)))
  assert.ok(control.every(paths => paths.some(path => path.structuralEffect?.currentlyEffective)))
  assert.ok(control[0].some(path => path.function === 'reduced' && !path.byeongCandidate))
  assert.ok(control[1].some(path => path.direction === 'unfavorable' && path.byeongCandidate))
  return { counterfactualOnly: { actual: actual.capacityBasis, withoutCombination: hypothetical.capacityBasis },
    adverseRootControl: { source: 'primary-07:L2128-L2133', roots: adverse.map(harmfulResource), actualControl: control } }
}
