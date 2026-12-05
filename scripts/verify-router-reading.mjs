import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'vite'
import { loadCurrentBRequest } from '../artifacts/review/filune-api-ab/current-b-request.mjs'
import { applyJudgmentCitationCorrections, applyManuscriptRevision, buildJudgmentRequest, buildManuscriptReviewRequest, buildManuscriptRevisionRequest,
  buildWritingRequest, readManuscriptReview, verifyWritingResponse } from '../artifacts/review/filune-api-ab/split-b.mjs'
import { hasRuleReview, personalJudgmentGuidance, personalManuscriptIssues, personalRuleChecks } from '../src/server/personalReadingChecks.ts'

globalThis.fetch = () => { throw new Error('Offline verification reached the network') }
const vite = await createServer({ appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false } })
const db = new DatabaseSync(':memory:')
try {
  const [{ buildRouterRequest }, { servePaidReading }, { resolveRouterBranchFacts }] = await Promise.all([
    vite.ssrLoadModule('/src/server/routerReading.ts'), vite.ssrLoadModule('/src/server/paidReading.ts'),
    vite.ssrLoadModule('/src/lib/routerFacts/branches.ts'),
  ])
  db.exec(await readFile(new URL('../migrations/0001_paid_readings.sql', import.meta.url), 'utf8'))
  const output = new URL('../artifacts/review/router-direct/', import.meta.url)
  await mkdir(output, { recursive: true })
  const birthplace = { code: 'KR:Seoul', countryCode: 'KR', region: '서울', city: '서울', displayName: '서울',
    latitude: 37.5665, longitude: 126.978, timezone: 'Asia/Seoul', standardMeridian: 135 }
  const birth = { date: { year: 1990, month: 2, day: 12 }, time: { known: true, value: { hour: 9, minute: 0 } },
    birthplace, gender: '男性', timeCorrectionMode: 'longitude' }
  const input = { birth, locale: 'ko', referenceTime: '2026-12-01T00:00:00.000Z' }
  const pair = { first: { birth }, second: { birth: { ...birth, date: { year: 1992, month: 8, day: 16 }, gender: '女性' } },
    locale: 'ja', referenceTime: input.referenceTime }
  const b = await loadCurrentBRequest()
  const bInstructions = b.input.find(({ role }) => role === 'developer').content.replace(/\r\n/gu, '\n')
  const rulesDir = new URL('../src/docs/router/', import.meta.url)
  const standards = await readFile(new URL('01-현행판단기준.md', rulesDir), 'utf8')
  const router = await readFile(new URL('00-통합명리라우터.md', rulesDir), 'utf8')
  const guidance = personalJudgmentGuidance(standards, router)
  const index = await readFile(new URL('02-원자료참조표.md', rulesDir), 'utf8')
  for (const document of [guidance.router, guidance.standards, index]) {
    const rules = document.trim().replace(/\r\n/gu, '\n')
    assert.ok(bInstructions.includes(rules))
    assert.ok(buildRouterRequest('offline', 'single-premium', input).instructions.replace(/\r\n/gu, '\n').includes(rules))
  }
  const personalInstructions = buildRouterRequest('offline', 'single-premium', input).instructions
  const compatibilityInstructions = buildRouterRequest('offline', 'compatibility', pair).instructions
  assert.doesNotMatch(personalInstructions, /## 2\. 궁합 |## R-15\. 궁합 /u)
  assert.match(compatibilityInstructions, /## 2\. 궁합 /u)
  assert.match(compatibilityInstructions, /## R-15\. 궁합 /u)
  assert.deepEqual(b.text.format.schema.properties.ruleReview.items.properties.rule.enum, personalRuleChecks)
  const manuscript = { greeting: '안녕, 루네야.\n\n반가워.\n\n네 이야기를 들려줄게.', chapters: personalRuleChecks.slice(0, 7).map((_, i) => ({
    id: String(i + 1), subtitle: '이야기', paragraphs: i === 3
      ? ['아버지와의 인연', '어머니와의 인연', '자식과의 인연']
      : i === 6 ? ['2020년 8월 ~ 2030년 8월', '2026년 11월 7일 ~ 2026년 12월 7일', '2026년 12월 1일',
        '루네가 전하는 너의 이야기였어.'] : ['모의 원고야.'],
  })) }
  const ruleReview = personalRuleChecks.map(rule => ({ rule, status: 'applied', basis: '모의 근거', finding: '모의 판단' }))
  const r06 = ruleReview.findIndex(({ rule }) => rule === 'R-06')
  assert.ok(r06 >= 0)
  assert.equal(hasRuleReview(ruleReview.filter(({ rule }) => rule !== 'R-06')), false)
  assert.equal(hasRuleReview(ruleReview.with(r06, { ...ruleReview[r06], status: 'not_applicable' })), false)
  const r06Order = /first record the useful factor.*Carry forward the R-02 determination into that same review.*hidden stems of the natal month branch.*actually emerges under G-03.*path it resolves.*independent function.*Then record whether the remaining pressure/su
  assert.match(bInstructions, r06Order)
  assert.match(buildJudgmentRequest(b).input[0].content, r06Order)
  assert.match(buildRouterRequest('offline', 'single-premium', input).instructions, r06Order)
  const response = output => ({ status: 'completed', output: [{ type: 'message',
    content: [{ type: 'output_text', text: JSON.stringify(output) }] }] })
  assert.deepEqual(personalManuscriptIssues(manuscript, 'ko'), [])
  const changed = structuredClone(manuscript)
  changed.chapters[3].paragraphs[2] = '자녀와의 인연'
  changed.chapters[6].paragraphs[0] = '2020년 8월 30일 ~ 2030년 8월 30일'
  changed.chapters[0].paragraphs[0] = '용신은 지지에서 힘을 얻어.'
  assert.deepEqual(new Set(personalManuscriptIssues(changed, 'ko')),
    new Set(['family_headings', 'astrology_terminology', 'period_granularity', 'period_headings']))
  verifyWritingResponse(response({ ...manuscript, ruleReview }), { requireRuleReview: true })
  assert.throws(() => verifyWritingResponse(response(manuscript), { requireRuleReview: true }), /rule_review_missing/u)
  assert.ok(buildJudgmentRequest(b).text.format.schema.required.includes('ruleReview'))
  const judgmentInstructions = buildJudgmentRequest(b).input.find(({ role }) => role === 'developer').content
  assert.doesNotMatch(judgmentInstructions, /1\. \*\*재성 통근과 실제 활용\.|7\. \*\*보호와 변화\./u)
  assert.match(judgmentInstructions, /\| Z-03 \|/u)
  assert.match(judgmentInstructions, /5\. \*\*인성과 비겁의 역할 변화\./u)
  assert.doesNotMatch(judgmentInstructions, /13\. \*\*개별 합충에서 연도 전체의 우열/u)
  assert.doesNotMatch(judgmentInstructions, /10\. \*\*운의 목적과 이동\./u)
  assert.match(judgmentInstructions, /\| L-02 \|/u)
  assert.match(judgmentInstructions, /\| L-03 \|/u)
  assert.match(judgmentInstructions, /해당 명식의 월령·격국·십성·실제 생극합/u)
  assert.doesNotMatch(judgmentInstructions, /07 자료에서 찾을 문구/u)
  const findings = response({ ruleReview, chapters: manuscript.chapters.map(({ id }) => ({ id, findings: [
    { basis: '모의 내부 용신 판단', meaning: '생활에 드러나는 의미', limit: '한계', period: null,
      sources: [{ filename: '자료.md', excerpt: '모의 근거 문장' }] },
  ] })) })
  findings.output.push({ type: 'file_search_call', results: [{ filename: '자료.md', text: '모의 근거 문장' }] })
  const writing = buildWritingRequest(b, findings)
  const citation = { filename: '자료.md', excerpt: '모의 근거 문장' }
  const correction = { chapter: '1', finding: 0, source: 0, before: citation,
    after: { ...citation, excerpt: '근거 문장' } }
  const corrected = applyJudgmentCitationCorrections(findings, [correction])
  assert.deepEqual(buildWritingRequest(b, corrected), writing)
  assert.throws(() => applyJudgmentCitationCorrections(corrected, [correction]), /does not match/u)
  assert.throws(() => buildWritingRequest(b, applyJudgmentCitationCorrections(findings, [
    { ...correction, after: { ...citation, excerpt: '검색에 없는 인용' } },
  ])), /not found in returned passages/u)
  assert.ok(!writing.text.format.schema.required.includes('ruleReview'))
  assert.doesNotMatch(writing.input.find(({ role }) => role === 'user').content, /모의 내부 용신 판단|ruleReview/u)
  const manuscriptReview = /반환 전 실제 초안의 각 장 첫 판단을.*성격 장의 일주 성향 누락.*수정한 원고만 반환한다/su
  assert.match(writing.input.find(({ role }) => role === 'developer').content, manuscriptReview)
  assert.match(bInstructions, manuscriptReview)
  assert.match(buildRouterRequest('offline', 'single-premium', input).instructions, manuscriptReview)
  const draft = response(manuscript)
  const reviewRequest = buildManuscriptReviewRequest(b, findings, draft)
  const reviewed = JSON.parse(reviewRequest.input[1].content)
  assert.equal(reviewed.findings.length, 7)
  assert.equal(reviewed.blocks[0].id, 'opening')
  assert.equal(reviewed.blocks.at(-1).text, '루네가 전하는 너의 이야기였어.')
  assert.deepEqual(readManuscriptReview(response({ issues: [] }), draft), [])
  const issue = { id: '2:0', category: 'clarity', problem: '문장이 모호함', correction: '행동을 분명히 밝힘' }
  const issues = readManuscriptReview(response({ issues: [issue] }), draft)
  assert.throws(() => readManuscriptReview(response({ issues: [issue, issue] }), draft), /duplicate/u)
  const revisionRequest = buildManuscriptRevisionRequest(b, findings, draft, issues)
  assert.deepEqual(JSON.parse(revisionRequest.input[1].content).issues, issues)
  const revised = applyManuscriptRevision(draft, response({
    replacements: [{ id: '2:0', text: '배운 내용을 비교해 중요한 차이를 찾아.' }],
  }), issues)
  const revisedManuscript = JSON.parse(revised.output[0].content[0].text)
  const expected = structuredClone(manuscript)
  expected.chapters[1].paragraphs[0] = '배운 내용을 비교해 중요한 차이를 찾아.'
  assert.deepEqual(revisedManuscript, expected)
  assert.throws(() => applyManuscriptRevision(draft, response({
    replacements: [{ id: '1:0', text: '표시되지 않은 문단이야.' }],
  }), issues), /Unexpected editorial replacement/u)
  assert.throws(() => applyManuscriptRevision(draft, response({
    replacements: [{ id: '7:0', text: '2021년 8월 ~ 2030년 8월' }],
  }), [{ ...issue, id: '7:0' }]), /changed a manuscript date/u)
  const duplicateReview = [...ruleReview.slice(0, -1), ruleReview[0]]
  assert.throws(() => verifyWritingResponse(response({ ...manuscript, ruleReview: duplicateReview }),
    { requireRuleReview: true }), /rule_review_missing/u)
  for (const [product, payload] of [['single-premium', input], ['compatibility', pair]]) {
    const wire = buildRouterRequest('offline-model-placeholder', product, payload)
    const decoded = JSON.parse(wire.input)
    if (product === 'compatibility') {
      const dayStemIds = new Set([decoded.facts.first, decoded.facts.second].flatMap((chart, index) =>
        chart.current[0].stems.filter(stem => stem.dayMaster).map(stem => (index + 1) + ':' + stem.id)))
      assert.equal(dayStemIds.size, 2)
      assert.ok(decoded.pairRelations.stems.every(relation =>
        !dayStemIds.has(relation.source) && !dayStemIds.has(relation.target)))
      assert.ok(decoded.pairRelations.stems.length > 0)
      assert.ok(decoded.pairRelations.branches.every(relation =>
        relation.participants.length === 2
        && new Set(relation.participants.map(id => id.split(':')[0])).size === 2
        && new Set(relation.participants.map(id => id.split(':')[1])).size === 1))
    }
    assert.ok(wire.instructions.includes('v1.2.1'))
    assert.equal(wire.text.format.schema.required.includes('ruleReview'), product === 'single-premium')
    assert.equal(decoded.sources.length, product === 'compatibility' ? 10 : 9)
    assert.ok(decoded.sources.every(source => source.text?.length > 100 || source.excerpts?.every(excerpt => excerpt.text.length > 100)))
    assert.doesNotMatch(wire.input, /"(natalJudgments|structuralSuccess|outcomes|writingGuide|semanticUnits|evidenceIds)"/u)
    for (const chart of product === 'compatibility' ? [decoded.facts.first, decoded.facts.second] : [decoded.facts]) {
      const scopes = chart.current
      assert.deepEqual(scopes.map(scope => scope.scope), ['natal', 'greatLuck', 'yearlyLuck', 'monthlyLuck', 'dailyLuck'])
      assert.equal(scopes[2].period.pillar, '丙午')
      assert.equal(chart.next.at(-1).period.pillar, '丁未')
      assert.ok(['forward', 'reverse'].includes(chart.greatLuck.direction))
      assert.equal(chart.greatLuck.cards.length, 8)
      assert.equal(chart.nextYearParentGreatLuckId, scopes[1].period.id)
      assert.ok(chart.next.every(scope => scope.period.id !== scopes[1].period.id))
      assert.notEqual(scopes[2].period.id, chart.next.at(-1).period.id)
      for (const scope of [...scopes, ...chart.next]) {
        const branchIds = new Set(scope.branches.map(branch => branch.id))
        assert.ok(scope.branch.relations.every(({ kind }) => !['break', 'harm', 'wonjin'].includes(kind)))
        assert.ok(scope.branch.relations.every(relation => relation.participants.every(id => branchIds.has(id))))
        assert.ok(scope.branch.directedActions.every(path => branchIds.has(path.source) && branchIds.has(path.target)))
      }
    }
    const body = JSON.stringify(wire)
    assert.ok(Buffer.byteLength(body) < 2_000_000)
    await writeFile(new URL(product + '-request.synthetic.json', output), body + '\n')
    console.log(product, Buffer.byteLength(body), 'bytes')
  }
  const { openAIReadingProvider } = await vite.ssrLoadModule('/src/server/openAIReading.ts')
  const openAI = openAIReadingProvider({ OPENAI_API_KEY: 'offline', FILUNE_READING_MODEL: 'offline' })
  const originalFetch = globalThis.fetch
  let apiOutput = { ...manuscript, ruleReview }
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/responses')
      assert.ok(JSON.parse(options.body).text.format.schema.required.includes('ruleReview'))
      return Response.json({ id: 'offline', model: 'offline', ...response(apiOutput),
        usage: { input_tokens: 0, output_tokens: 0 } })
    }
    const accepted = await openAI.request('single-premium', input)
    assert.deepEqual(accepted.output, manuscript)
    assert.deepEqual(accepted.ruleReview, ruleReview)
    apiOutput = { ...changed, ruleReview }
    const rejected = await openAI.request('single-premium', input)
    assert.equal(rejected.output, undefined)
    assert.ok(rejected.issues.includes('family_headings'))
  } finally {
    globalThis.fetch = originalFetch
  }
  for (const [characters, kind] of [['寅午戌申', 'three'], ['寅卯辰酉', 'season'], ['寅戌申', null]]) {
    const result = resolveRouterBranchFacts('audit', [...characters].map((branch, id) => ({ branch, id: String(id), scope: 'natal' })))
    if (kind) {
      const group = result.strength.find(item => item.kind === kind)
      assert.ok(group)
      assert.ok(result.relations.some(item => item.id === group.id) && result.bonding.some(item => item.id === group.id))
    } else assert.equal(result.strength.length, 0)
    assert.ok(result.protectiveEffects.some(relation => relation.movement === 'possible'
      && relation.members.length === 2 && relation.members.every(member => member.harmfulAction === 'excluded_by_protection')))
  }
  const branches = [...'子丑酉未'].map((branch, id) => ({ branch, id: String(id), scope: 'natal' }))
  const supported = resolveRouterBranchFacts('clash-both', branches)
  const clash = supported.protectiveEffects.find(relation => relation.kind === 'clash')
  assert.deepEqual(clash.members.map(member => [member.id, member.harmfulAction]),
    [['1', 'excluded_by_protection'], ['3', 'excluded_by_protection']])
  assert.equal(clash.movement, 'possible')
  assert.equal(supported.protectiveEffects.find(relation => relation.kind === 'punishment')
    .members.find(member => member.id === '3').harmfulAction, 'applies')
  const unsupported = resolveRouterBranchFacts('clash-no-binding', branches.filter(branch => ['丑', '未'].includes(branch.branch)))
  assert.deepEqual(unsupported.protectiveEffects.find(relation => relation.kind === 'clash').members
    .map(member => member.harmfulAction), ['applies', 'applies'])
  const inherited = resolveRouterBranchFacts('clash-inherited', branches.filter(branch => ['子', '未'].includes(branch.branch)), [
    { id: 'earlier-binding', kind: 'six_combination', participants: ['0', '1'] },
    { id: 'earlier-clash', kind: 'clash', participants: ['1', '3'] },
  ])
  assert.deepEqual(inherited.carriedContacts[0].members.map(member => [member.id, member.harmfulAction]),
    [['3', 'excluded_by_protection']])
  const env = {
    FILUNE_READINGS: { prepare(sql) {
      const stmt = db.prepare(sql)
      return { bind(...args) {
        return { first: async () => stmt.get(...args) ?? null,
          run: async () => ({ meta: { changes: Number(stmt.run(...args).changes) } }) }
      } }
    } },
    FILUNE_PURCHASES: { async fetch(request) {
      const id = request.url.split('/').at(-1)
      if (request.headers.get('Cookie') !== 'Session=synthetic') return new Response(null, { status: 403 })
      return Response.json({ purchaseId: id, ownerId: 'test', product: id === 'pair' ? 'compatibility' : 'single-premium',
        paid: true, input: id === 'pair' ? pair : input })
    } },
  }
  let generations = 0
  const outputFixture = { greeting: 'Offline fixture', chapters: [{ id: '1', subtitle: 'Fixture', paragraphs: ['Test text'] }] }
  const provider = () => ({ name: 'offline', model: 'fake', async request(product, payload) {
    generations++
    buildRouterRequest('fake', product, payload)
    return { output: outputFixture, usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 } }
  } })
  const call = (id, method = 'GET', cookie = 'Session=synthetic', origin = 'https://filune.test') =>
    servePaidReading(new Request('https://filune.test/api/paid-reading/' + id,
      { method, headers: { Cookie: cookie, Origin: origin } }), env, provider)
  assert.equal((await call('single', 'POST', 'wrong')).status, 404)
  assert.equal((await call('single', 'POST', 'Session=synthetic', 'https://other.test')).status, 403)
  db.prepare('INSERT INTO paid_readings (purchase_id, owner_id, reading_input, status, published) VALUES (?, ?, ?, ?, ?)')
    .run('old', 'test', '{}', 'published', JSON.stringify({ legacyStoredText: 'preexisting' }))
  assert.deepEqual((await (await call('old')).json()).reading, { legacyStoredText: 'preexisting' })
  const submissions = await Promise.all([call('single', 'POST'), call('single', 'POST')])
  assert.ok(submissions.some(res => res.status === 200))
  assert.equal(generations, 1)
  for (const id of ['single', 'pair']) {
    if (id === 'pair') assert.equal((await call(id, 'POST')).status, 200)
    assert.deepEqual((await (await call(id)).json()).reading.chapters, outputFixture.chapters)
  }
  assert.equal(generations, 2)
  console.log('Offline request, entitlement, lease, publication and reread passed')
} finally {
  db.close()
  await vite.close()
}
