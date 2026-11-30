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
  const [{ buildReadingEvidence }, { claimRegistry, generateReading }, { servePaidReading }, { runJudgmentCore },
    { openAIReadingProvider, packReadingPayload }, { periodIntent }] = await Promise.all([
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
  await save('1985-calendar-vs-specified.json', JSON.stringify({ calendar: assessed.chart, specified, polarity: { yang, yin: 8 - yang },
    note: 'Specified fixtures use test intervals, not birth-derived transition dates. Birth time is unknown.' }, null, 2))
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
  const trace = (snapshot, candidates) => ({ sourceCandidates: candidates, structuralSuccess: snapshot.structuralSuccess,
    paths: snapshot.actualFunctions.filter(item => item.structuralEffect?.currentlyEffective), goalSpecificVerdict: 'unconfirmed' })
  await save('period-intent-source-traces.json', JSON.stringify({
    annual: trace(annualSource, annualCandidates), monthly: trace(monthlySource, monthlyCandidates),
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
  const provider = { name: 'mock', model: 'fixture', async request(kind, _, payload) {
    calls++
    if (kind === 'manuscript' && truncateDraft) {
      truncateDraft = false
      return { output: null, usage: { model: 'fixture', responseId: 'mock-truncation', inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 } }
    }
    const { evidence, eligibleCitationIds, repair } = JSON.parse(payload)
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
  for (const id of ['CS-005', 'CS-126', 'CS-127', '1985']) {
    const input = id === '1985' ? sample : { ...base, birth: birth(fixture[id].date, { known: true, value: fixture[id].time }),
      referenceTime: id === 'CS-126' ? '2027-07-15T00:00:00Z' : '2027-01-15T00:00:00Z' }
    const evidence = buildReadingEvidence(input)
    assert.ok(evidence.scopes.some(scope => scope.scope === 'natal'))
    assert.ok(!Object.hasOwn(evidence, 'birthInput'))
    for (const locale of ['ko', 'ja', 'en']) {
      const result = await generateReading({ ...evidence, locale }, provider)
      assert.equal(result.status, 'validated')
      metrics[`${id}-${locale}`] = { characters: result.characters, attempts: result.attempts, usage: result.usage,
        packedEvidenceBytes: Buffer.byteLength(packReadingPayload(JSON.stringify(evidence)).packed) }
      await save(`${id}-${locale}.mock.json`, JSON.stringify(result, null, 2))
    }
    if (id === '1985') await save('1985-unknown-time.evidence.json', JSON.stringify(evidence, null, 2))
  }
  rejectReview = true
  const rejected = await generateReading(assessed, provider)
  assert.equal(rejected.status, 'failed')
  assert.equal(rejected.attempts, 2)
  await save('semantic-rejection.mock.json', JSON.stringify(rejected, null, 2))
  rejectReview = false
  truncateDraft = true
  const retry = await generateReading(assessed, provider)
  assert.equal(retry.status, 'validated')
  assert.deepEqual(retry.failures, [['invalid_manuscript']])
  assert.equal(retry.attempts, 2)
  await save('truncation-retry.mock.json', JSON.stringify(retry, null, 2))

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
  console.log('Hybrid mock: 12 manuscripts, two semantic rejection attempts, SQLite publication, concurrent claims, authorization and replay verified.')
  console.log('Calendar:', Object.fromEntries(Object.entries(assessed.chart.pillars).map(([key, value]) => [key, value.value?.ganZhi ?? value.status])))
  console.log('Evidence bytes:', Buffer.byteLength(JSON.stringify(assessed)))
} finally {
  db.close()
  await vite.close()
}
