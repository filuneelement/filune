import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'vite'

const vite = await createServer({ appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false } })
const output = new URL('../artifacts/hybrid/', import.meta.url)
const write = process.argv.includes('--write')
const save = async (file, data) => {
  if (write) await writeFile(new URL(file, output), data)
}
const db = new DatabaseSync(':memory:')
try {
  if (write) await mkdir(output, { recursive: true })
  const load = path => vite.ssrLoadModule(`/src/${path}.ts`)
  const [{ buildReadingEvidence, scopeEvidence, polarity }, { claimRegistry, generateReading }, { servePaidReading }, { runJudgmentCore },
    { openAIReadingProvider, packReadingPayload, buildResponsesRequest }, { periodIntent }] = await Promise.all([
    load('lib/reading/hybrid/evidence'), load('lib/reading/hybrid/generate'), load('server/paidReading'), load('lib/judgment/core/luckScope'),
    load('server/openAIReading'), load('lib/reading/hybrid/periodIntent'),
  ])
  assert.equal(periodIntent('偏財', '正官')[0].sourceId, 'primary-07:L1205-L1210')
  assert.equal(periodIntent('正官', '正財')[0].sourceId, 'primary-07:L2196-L2202')
  assert.deepEqual(periodIntent('正財', '偏官'), [])
  const ref = 'fact:' + 'a'.repeat(60)
  const transport = packReadingPayload(JSON.stringify({ evidenceIds: [ref], reference: ref }))
  assert.equal(JSON.parse(transport.packed).reference, '@ref1')
  assert.deepEqual(transport.restore('{"evidenceIds":["@ref1"]}'), { evidenceIds: [ref] })
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(url, 'https://api.openai.com/v1/responses')
      const body = JSON.parse(init.body)
      assert.equal(body.store, false)
      assert.equal(body.text.format.strict, true)
      return Response.json({ id: 'mock-http', model: 'fixture', status: 'incomplete', output: [],
        usage: { input_tokens: 40, input_tokens_details: { cached_tokens: 12 }, output_tokens: 2 } })
    }
    const response = await openAIReadingProvider({ OPENAI_API_KEY: 'fixture-secret', FILUNE_READING_MODEL: 'fixture' })
      .request('manuscript', 'fixture', '{}', { type: 'object' })
    assert.equal(response.output, null)
    assert.equal(response.usage.cachedInputTokens, 12)
  } finally {
    globalThis.fetch = realFetch
  }
  const fixture = JSON.parse(await readFile(new URL('./fixtures/byeong-judgment-inputs.json', import.meta.url), 'utf8'))
  const base = { locale: 'ko', referenceTime: '2026-11-30T00:00:00Z' }
  const birth = (date, time) => ({ date, time, timeCorrectionMode: 'none', gender: '女性' })
  const sample = { ...base, birth: birth({ year: 1985, month: 1, day: 22 }, { known: false }) }
  const assessed = buildReadingEvidence(sample)
  const pillar = (position, [stem, branch]) => ({ stem: { id: `${position}:stem`, value: stem },
    branch: { id: `${position}:branch`, value: branch } })
  const validity = (periodId, from, to) => ({ periodId, from: { kind: 'exact', instant: from }, to: { kind: 'exact', instant: to } })
  const natal = Object.fromEntries(Object.entries({ year: '甲子', month: '丁丑', day: '辛酉', time: '乙未' })
    .map(([position, value]) => [position, pillar(position, value)]))
  const fixtureCore = (natal, great = '癸酉', annual = '丙午', month = '己亥', natalCombinations = []) => runJudgmentCore({
    executionId: 'hybrid-specified-pillars', natal, natalCombinations, stemReachPolicy: 'intervening-control-v1',
    referenceTime: base.referenceTime,
    natalValidity: validity('fixture natal', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z'),
    luck: [
      ['greatLuck', great, '2020-01-01T00:00:00Z', '2030-01-01T00:00:00Z'],
      ['yearlyLuck', annual, '2026-02-04T00:00:00Z', '2027-02-04T00:00:00Z'],
      ['monthlyLuck', month, '2026-11-07T00:00:00Z', '2026-12-07T00:00:00Z'],
      ['dailyLuck', '癸卯', '2026-11-29T15:00:00Z', '2026-11-30T15:00:00Z'],
    ].map(([scope, value, start, end]) => ({ scope, pillar: pillar(scope, value), validity: validity(scope, start, end) })),
  })
  const specified = fixtureCore(natal)
  assert.ok(specified[1].roleEngine.roleHistory.some(role => role.role === 'YongShen' && role.entityId === 'greatLuck:stem'
    && specified[1].roleEngine.currentRoles.some(state => state.roleId === role.roleId && state.currentFunction === 'operating')))
  const edge = (snapshot, from, to) => {
    const fact = snapshot.stemFacts.find(fact => fact.action === 'generate' && fact.source.id === `${from}:stem` && fact.target.id === `${to}:stem`)
    return snapshot.actualFunctions.find(actual => actual.relationFactId === fact?.id)
  }
  assert.equal(specified[0].patternContext.branchPattern, '偏印')
  assert.equal(specified[0].patternContext.effectiveManifestedYongShen.length, 0)
  assert.equal(edge(specified[0], 'year', 'month')?.structuralEffect.currentlyEffective, true)
  assert.equal(edge(specified[0], 'time', 'month')?.structuralEffect.blockedBy.kind, 'intervening_control')
  assert.ok(specified[0].branchDamage.flowEdges?.some(edge => edge.source.branch === '丑' && edge.target.branch === '酉'))
  assert.ok(specified[0].branchDamage.flowEdges?.some(edge => edge.source.branch === '酉' && edge.target.branch === '子'))
  assert.notEqual(edge(fixtureCore({ ...natal, day: pillar('day', '癸酉') })[0], 'time', 'month')?.structuralEffect.blockedBy?.kind, 'intervening_control')
  assert.notEqual(edge(fixtureCore(natal, '丁酉')[1], 'time', 'greatLuck')?.structuralEffect.blockedBy?.kind, 'intervening_control')
  assert.equal(assessed.polarity.unknown, 2)
  const yang = Object.values(natal).flatMap(item => [item.stem.value, item.branch.value])
    .filter(symbol => '甲丙戊庚壬子寅辰午申戌'.includes(symbol)).length
  assert.equal(yang, 2)
  // The same hypothetical wall clock already used by the unknown-time
  // regression confirms that the service can run the supplied natal pillars.
  const clockControl = buildReadingEvidence({ ...sample, birth: { ...sample.birth, time: { known: true, value: { hour: 14, minute: 22 } } } })
  assert.deepEqual(Object.entries(clockControl.chart.pillars).sort().map(([, value]) => value.value.ganZhi),
    Object.entries(natal).sort().map(([, item]) => item.stem.value + item.branch.value))
  const reviewScopes = specified.map((snapshot, index) => ({ ...scopeEvidence(snapshot, '辛', '女性'),
    placement: index === 0 ? 'natal' : 'specified_scenario' }))
  const reviewEvidence = { ...assessed, reviewOnly: true, chart: clockControl.chart,
    scopes: reviewScopes, polarity: polarity(clockControl.chart, '女性', reviewScopes[0]),
    personality: { natal: clockControl.personality.natal }, natalJudgments: undefined,
    outcomes: [], eventTiming: [], semanticUnits: [], approvedMeanings: [], factIndex: [],
    limits: [...assessed.limits, 'Private specified-pillar scenario. All validity intervals are synthetic; do not use them in the prose.'],
  }
  const { interpretationKnowledge } = await load('lib/reading/hybrid/interpretationKnowledge')
  reviewEvidence.interpretationKnowledge = interpretationKnowledge(reviewEvidence)
  assert.ok(reviewEvidence.interpretationKnowledge.applied.some(note => note.subject === 'work_and_responsibility'))
  assert.ok(reviewEvidence.interpretationKnowledge.applied.some(note => note.subject === 'kinship'))
  await save('1985-specified.review-evidence.json', JSON.stringify(reviewEvidence, null, 2))
  await save('1985-calendar-vs-specified.json', JSON.stringify({ calendar: assessed.chart, specified, polarity: { yang, yin: 8 - yang },
    serviceClockControl: clockControl.scopes.map(({ scope, structuralSuccess, capacityBasis, roleDecisions }) =>
      ({ scope, structuralSuccess, capacityBasis, roleDecisions })),
    note: 'Specified fixtures use test intervals. The service clock control uses the existing 14:22 test fixture as a hypothetical input. Actual birth time and transitions remain unknown.' }, null, 2))
  const chart = pillars => Object.fromEntries(['year', 'month', 'day', 'time'].map((position, i) => [position, pillar(position, pillars[i])]))
  const annualSource = fixtureCore(chart(['戊辰', '丙辰', '丙申', '壬辰']), '己未', '庚子')[2]
  assert.equal(annualSource.incomingStem.tenGod, '偏財')
  const annualCandidates = periodIntent(annualSource.incomingStem.tenGod,
    annualSource.branchContexts.find(item => item.id === 'yearlyLuck:branch').tenGod)
  assert.equal(annualCandidates.length, 1)
  assert.equal(annualSource.structuralSuccess.overall.grade, '不利優勢')
  const monthlySource = fixtureCore(chart(['己酉', '甲戌', '戊辰', '丙辰']), '丁丑', '甲申', '乙亥', [['year:stem', 'month:stem']])[3]
  assert.equal(monthlySource.incomingStem.tenGod, '正官')
  assert.equal(monthlySource.directStems.some(stem => stem.scope === 'greatLuck'), false)
  const monthlyCandidates = periodIntent(monthlySource.incomingStem.tenGod,
    monthlySource.branchContexts.find(item => item.id === 'monthlyLuck:branch').tenGod)
  assert.equal(monthlyCandidates.length, 1)
  const roleChange = fixtureCore(chart(['辛未', '辛丑', '丁酉', '丙午']), '丁巳', '癸卯', '壬戌', [['month:stem', 'time:stem']])[3]
  const roleChangeScope = scopeEvidence(roleChange, '丁', '女性')
  assert.ok(roleChangeScope.periodIntent.candidates.some(candidate => candidate.sourceId === 'primary-07:L1149-L1151'))
  const relief = fixtureCore(chart(['丁巳', '癸丑', '辛未', '丁酉']), '丁巳', '甲辰', '己巳')[3]
  assert.ok(relief.combinationEffects.some(effect => effect.currentlyEffective
    && effect.participants.includes('yearlyLuck:stem') && effect.participants.includes('monthlyLuck:stem')))
  assert.ok(relief.directStems.every(stem => stem.scope !== 'greatLuck'))
  const trace = (snapshot, candidates) => ({ sourceCandidates: candidates, structuralSuccess: snapshot.structuralSuccess,
    paths: snapshot.actualFunctions.filter(item => item.structuralEffect?.currentlyEffective), goalSpecificVerdict: 'unconfirmed' })
  await save('period-intent-source-traces.json', JSON.stringify({
    annual: trace(annualSource, annualCandidates), monthly: trace(monthlySource, monthlyCandidates),
    roleChange: trace(roleChange, roleChangeScope.periodIntent.candidates),
    relief: { ...trace(relief, []), combinationEffects: relief.combinationEffects,
      resolutions: relief.roleEngine.resolutionPaths, limits: 'The containing great luck is a control input; the source does not confirm it for this year.' },
    exampleKorean: '올해는 새 일을 벌여 수입을 늘리고 자리를 잡는 데 관심이 갈 수 있어. 다만 일을 키울수록 감당할 일이 많아지기 쉬운 시기야.',
    note: 'Structural source replays use artificial evaluation intervals. L2198 names 甲申 but mentions 辰 in the same passage. The replay uses the named 甲申, so the 辰-specific result remains unverified.',
  }, null, 2))

  const copy = {
    ko: ['낯선 문제를 이해하는 방식', '배운 것을 다뤄 보는 힘', '부담을 느끼는 순간', '가까워지는 속도', '일에 몰입하는 방식', '돈을 대하는 태도', '지금 살펴볼 흐름'],
    ja: ['物事を受け止める姿勢', '学びを使う力', '負担を感じる場面', '人との距離', '仕事への向き合い方', 'お金との付き合い方', 'これからの流れ'],
    en: ['How you take things in', 'What you do well', 'Where pressure builds', 'Getting closer to others', 'How you approach work', 'Your relationship with money', 'The months ahead'],
  }
  let calls = 0
  let rejectReview = false
  let truncateDraft = false
  let requestMetrics
  const provider = { name: 'mock', model: 'fixture', async request(kind, instructions, payload, schema) {
    calls++
    if (kind === 'manuscript' && truncateDraft) {
      truncateDraft = false
      return { output: null, usage: { model: 'fixture', responseId: 'mock-truncation', inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 } }
    }
    const { evidence, eligibleCitationIds, repair } = JSON.parse(payload)
    if (requestMetrics) {
      const request = buildResponsesRequest('dry-run-model', kind, instructions, payload, schema)
      assert.deepEqual(request.expand(), JSON.parse(payload))
      requestMetrics[kind] = { bodyBytes: request.bytes, inputBytes: Buffer.byteLength(payload),
        packedInputBytes: Buffer.byteLength(request.packed), shortReferences: request.referenceCount,
        repeatedReferences: request.repeatedReferences, repeatedReferenceBytes: request.repeatedReferenceBytes }
    }
    if (repair) assert.deepEqual(repair.chapterIds, [7])
    const output = kind === 'review' ? { passed: !rejectReview, issues: rejectReview
      ? [{ chapterId: 7, paragraphIndex: 0, code: 'intent_treated_as_outcome' }] : [] } : {
      greeting: 'Mock verification fixture', chapters: copy[evidence.locale].map((text, index) => ({
        id: index + 1, subtitle: text, paragraphs: [{ text, evidenceIds: [eligibleCitationIds.find(id =>
          !claimRegistry(evidence).get(id).period)], direction: 'undetermined', periodScopeIds: [],
        palaceAndKinshipIds: [], conditional: true }],
      })),
    }
    return { output, usage: { model: 'fixture', responseId: `mock-${calls}`, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 } }
  } }
  const metrics = {}
  const transportMetrics = {}
  requestMetrics = {}
  assert.equal((await generateReading(reviewEvidence, provider)).status, 'validated')
  transportMetrics['1985-specified'] = { evidenceBytes: Buffer.byteLength(JSON.stringify(reviewEvidence)),
    knowledgeBytes: Buffer.byteLength(JSON.stringify(reviewEvidence.personality)), requests: requestMetrics }
  const male = { ...base, birth: {
    date: { year: 1985, month: 1, day: 4 }, time: { known: true, value: { hour: 9, minute: 0 } },
    gender: '男性', timeCorrectionMode: 'longitude',
    birthplace: { code: 'KR:Seoul', countryCode: 'KR', region: '서울', city: '서울', displayName: '서울',
      latitude: 37.5665, longitude: 126.978, timezone: 'Asia/Seoul', standardMeridian: 135 },
  } }
  const female = { ...sample, birth: { ...sample.birth, time: { known: true, value: { hour: 14, minute: 22 } } } }
  const cases = { '1985': sample, '1985-female': female, '1985-male': male }
  for (const id of ['CS-005', 'CS-126', 'CS-127', ...Object.keys(cases)]) {
    const input = cases[id] ?? { ...base, birth: birth(fixture[id].date, { known: true, value: fixture[id].time }),
      referenceTime: id === 'CS-126' ? '2027-07-15T00:00:00Z' : '2027-01-15T00:00:00Z' }
    const evidence = buildReadingEvidence(input)
    assert.ok(evidence.interpretationKnowledge.personality.some(item => item.type === 'day_pillar'))
    assert.ok(evidence.scopes.some(scope => scope.scope === 'natal'))
    assert.ok(!Object.hasOwn(evidence, 'birthInput'))
    assert.ok(evidence.personality.refinement.tenGods.every(item => !item.excessEvidenceRefs.length))
    if (id === '1985-male') assert.ok(evidence.personality.refinement.resourceAbsence)
    if (id === '1985-female') assert.equal(evidence.personality.refinement.resourceAbsence, undefined)
    for (const locale of ['ko', 'ja', 'en']) {
      requestMetrics = locale === 'ko' ? {} : undefined
      const result = await generateReading({ ...evidence, locale }, provider)
      assert.equal(result.status, 'validated')
      metrics[`${id}-${locale}`] = { characters: result.characters, attempts: result.attempts, usage: result.usage,
        packedEvidenceBytes: Buffer.byteLength(packReadingPayload(JSON.stringify(evidence)).packed) }
      await save(`${id}-${locale}.mock.json`, JSON.stringify(result, null, 2))
      if (requestMetrics) transportMetrics[id] = {
        evidenceBytes: Buffer.byteLength(JSON.stringify(evidence)),
        knowledgeBytes: Buffer.byteLength(JSON.stringify({ personality: evidence.personality, approvedMeanings: evidence.approvedMeanings })),
        requests: requestMetrics,
      }
    }
    if (id === '1985') await save('1985-unknown-time.evidence.json', JSON.stringify(evidence, null, 2))
  }
  rejectReview = true
  const rejected = await generateReading(assessed, provider)
  assert.equal(rejected.status, 'failed')
  assert.equal(rejected.attempts, 2)
  await save('semantic-rejection.mock.json', JSON.stringify(rejected, null, 2))
  rejectReview = false
  const tooShort = await generateReading(assessed, { ...provider, requiresPublicationQuality: true })
  assert.equal(tooShort.status, 'failed')
  assert.deepEqual(tooShort.failures, [['insufficient_publication_depth'], ['insufficient_publication_depth']])
  truncateDraft = true
  const retry = await generateReading(assessed, provider)
  assert.equal(retry.status, 'validated')
  assert.equal(retry.failures[0][0], 'invalid_manuscript')
  assert.equal(JSON.parse(retry.failures[0][1]).code, 'manuscript_shape')
  assert.equal(retry.attempts, 2)
  await save('truncation-retry.mock.json', JSON.stringify(retry, null, 2))
  let invalidLanguageInjected = false
  const repaired = await generateReading(assessed, { ...provider, async request(...args) {
    const [kind, , input] = args
    const response = await provider.request(...args)
    if (kind === 'manuscript' && !invalidLanguageInjected) {
      invalidLanguageInjected = true
      response.output.chapters[6].paragraphs[0].text += ' 정인'
    } else if (kind === 'manuscript') {
      const { feedback, repair } = JSON.parse(input)
      assert.deepEqual(repair.chapterIds, [7])
      assert.deepEqual(JSON.parse(feedback[1]).detail, '정인')
      assert.equal(JSON.parse(feedback[1]).code, 'customer_language')
    }
    return response
  } })
  assert.equal(repaired.status, 'validated')
  assert.equal(repaired.attempts, 2)

  db.exec(await readFile(new URL('../migrations/0001_paid_readings.sql', import.meta.url), 'utf8'))
  const env = { FILUNE_READINGS: { prepare(sql) { return { bind(...params) {
    const stmt = db.prepare(sql)
    return { first: async () => stmt.get(...params), run: async () => ({ meta: { changes: stmt.run(...params).changes } }) }
  } } } }, FILUNE_PURCHASES: { async fetch(request) {
    return request.headers.get('authorization') !== 'Bearer owner' ? new Response(null, { status: 403 })
      : Response.json({ purchaseId: 'fixture', ownerId: 'owner', paid: true, product: 'single-premium', input: sample })
  } } }
  const request = (method, owner = 'owner') => servePaidReading(new Request('https://example.test/api/paid-reading/fixture', {
    method, headers: { authorization: `Bearer ${owner}`, origin: 'https://example.test' },
  }), env, () => provider)
  assert.equal((await request('GET', 'other')).status, 404)
  assert.equal((await (await request('GET')).json()).status, 'pending')
  const prior = calls
  const concurrent = await Promise.all([request('POST'), request('POST')])
  assert.ok(concurrent.some(response => response.status === 200))
  assert.equal(calls - prior, 2)
  const reread = await (await request('GET')).json()
  assert.equal(reread.status, 'published')
  assert.equal(reread.reading.referenceTime, new Date(sample.referenceTime).toISOString())
  assert.equal(calls - prior, 2)
  assert.equal(reread.reading.chapters.length, 7)
  assert.equal(typeof reread.reading.chapters[0].paragraphs[0], 'string')
  const stored = db.prepare('SELECT audit, attempt_history, published_at FROM paid_readings WHERE purchase_id = ?').get('fixture')
  assert.ok(stored.published_at)
  assert.ok(JSON.parse(stored.audit).manuscript.chapters[0].paragraphs[0].evidenceIds.length)
  assert.equal(JSON.parse(stored.attempt_history).length, 1)
  await save('metrics.mock.json', JSON.stringify(metrics, null, 2))
  await save('request-sizes.dry-run.json', JSON.stringify(transportMetrics, null, 2))
  console.log(`Hybrid mock: ${Object.keys(metrics).length} manuscripts, two semantic rejection attempts, SQLite publication, concurrent claims, authorization and replay verified.`)
  console.log('Calendar:', Object.fromEntries(Object.entries(assessed.chart.pillars).map(([key, value]) => [key, value.value?.ganZhi ?? value.status])))
  console.log('Evidence bytes:', Buffer.byteLength(JSON.stringify(assessed)))
} finally {
  db.close()
  await vite.close()
}
