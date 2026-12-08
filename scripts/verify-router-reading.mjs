import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'vite'
import { hasRuleReview, personalManuscriptIssues, personalRuleChecks } from '../src/server/personalReadingChecks.ts'

globalThis.fetch = () => { throw new Error('Offline verification reached the network') }
const vite = await createServer({ appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false } })
const db = new DatabaseSync(':memory:')
try {
  const [router, { servePaidReading }, { resolveRouterBranchFacts }] = await Promise.all([
    vite.ssrLoadModule('/src/server/routerReading.ts'), vite.ssrLoadModule('/src/server/paidReading.ts'),
    vite.ssrLoadModule('/src/lib/routerFacts/branches.ts'),
  ])
  const { buildRouterRequest } = router
  const compatibilityVersion = router.compatibilityPromptVersion ?? router.promptVersion
  assert.equal(compatibilityVersion, 'router-v1.2.1')
  // The checked-in Worker still exports a single version for both products.
  const personalV4 = router.compatibilityPromptVersion
    ? await vite.ssrLoadModule('/src/server/personalReadingV4.ts') : undefined
  const personalVersion = personalV4?.personalPromptVersion ?? router.promptVersion
  const reviewRules = personalV4?.personalV4RuleChecks ?? personalRuleChecks
  const validateReview = personalV4?.hasPersonalV4Review ?? hasRuleReview
  db.exec(await readFile(new URL('../migrations/0001_paid_readings.sql', import.meta.url), 'utf8'))
  const birthplace = { code: 'KR:Seoul', countryCode: 'KR', region: '서울', city: '서울', displayName: '서울',
    latitude: 37.5665, longitude: 126.978, timezone: 'Asia/Seoul', standardMeridian: 135 }
  const birth = { date: { year: 1990, month: 2, day: 12 }, time: { known: true, value: { hour: 9, minute: 0 } },
    birthplace, gender: '男性', timeCorrectionMode: 'longitude' }
  const input = { birth, locale: 'ko', referenceTime: '2026-12-01T00:00:00.000Z' }
  const pair = { first: { birth }, second: { birth: { ...birth, date: { year: 1992, month: 8, day: 16 }, gender: '女性' } },
    locale: 'ja', referenceTime: input.referenceTime }
  const personalRequest = buildRouterRequest('offline', 'single-premium', input)
  const normalizeLines = text => text.replace(/\r\n/gu, '\n')
  const personalInstructions = normalizeLines(personalRequest.instructions)
  const compatibilityInstructions = buildRouterRequest('offline', 'compatibility', pair).instructions
  const labRules = new URL('../FILUNE-JUDGMENT-LAB/rules/', import.meta.url)
  const rules = (await readdir(labRules)).filter(name => name.endsWith('.md'))
  assert.deepEqual(rules.filter(name => name.startsWith('FILUNE-Common-Rules-Integrated')),
    ['FILUNE-Common-Rules-Integrated-v4.1.md'])
  assert.equal(rules.filter(name => name.startsWith('FILUNE-Gyeok-')).length, 8)
  const documents = await Promise.all(rules.map(async name => [name,
    normalizeLines(await readFile(new URL(name, labRules), 'utf8')).trim(),
  ]))
  const common = documents.find(([name]) => name === 'FILUNE-Common-Rules-Integrated-v4.1.md')[1]
  assert.match(common, /^# FILUNE 공통 판단 규칙 통합본 v4\.1 — 01~12장\s*$/mu)
  assert.match(common, /본기가 비겁인 미투출 예외/u)
  assert.match(common, /원국의 기의 맺힘을 기준으로 해당 운에 대한 반응과 기존 기능의 강화·약화·정지·회복을 판단한다\./u)
  assert.match(common, /\| 년지 \| 조상궁 \|/u)
  assert.match(common, /부모궁의 판단은 월지로 한정한다\./u)
  assert.doesNotMatch(common, /조상덕|조상·부친|조상과의 인연/u)
  assert.deepEqual([...common.matchAll(/^#### ([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ])\. /gmu)].map(([, chapter]) => chapter),
    [...'ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ'])
  if (personalV4) {
    assert.equal(personalVersion, 'judgment-lab-v4.1')
    for (const [name, text] of documents) assert.ok(personalInstructions.includes(text), name)
    const bundledGuide = new URL('../src/docs/judgment-lab/writing/FILUNE-Interpretation-Writing-Guide.md', import.meta.url)
    assert.ok(personalInstructions.includes(normalizeLines(await readFile(bundledGuide, 'utf8')).trim()))
    assert.doesNotMatch(personalInstructions, /조상덕|조상·부친|조상과의 인연|v1\.2\.1|# 원자료 참조표/u)
  }
  assert.doesNotMatch(personalInstructions, /FILUNE-Common-Rules-Integrated-v4\.md|## 2\. 궁합 |## R-15\. 궁합 /u)
  assert.match(compatibilityInstructions, /## 2\. 궁합 /u)
  assert.match(compatibilityInstructions, /## R-15\. 궁합 /u)
  assert.doesNotMatch(compatibilityInstructions, /FILUNE 공통 판단 규칙 통합본/u)
  assert.deepEqual(personalRequest.text.format.schema.properties.ruleReview.items.properties.rule.enum, reviewRules)
  const primary = new URL('../src/docs/router/sources/primary/', import.meta.url)
  const [examples, relations] = await Promise.all([
    readFile(new URL('07-사주풀이예시.md', primary), 'utf8'),
    readFile(new URL('06-합충형파해.md', primary), 'utf8'),
  ])
  const locations = personalV4
    ? JSON.parse(await readFile(new URL('07-사주풀이예시.excerpts.json', primary), 'utf8'))
    : JSON.parse(personalRequest.input).sources.find(source => source.path === 'primary/07-사주풀이예시.md').excerpts
      .map(({ from, to }) => ({ from, to }))
  const selections = personalV4
    ? await readFile(new URL('./fixtures/reading-example-anchors.json', import.meta.url), 'utf8').then(JSON.parse)
      .catch(error => { if (error.code !== 'ENOENT') throw error })
    : undefined
  const sourceKey = text => text.replace(/<[^>]+>/gu, '')
    .replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&#x27;/gu, "'").replace(/&amp;/gu, '&')
    .normalize('NFKC').replace(/[\s\p{Cf}]/gu, '')
  assert.equal(locations.length, 15)
  if (selections) {
    assert.deepEqual(locations.map(location => location.legacyLines), selections.map(selection => selection.legacyLines))
  }
  const exampleLines = normalizeLines(examples).split('\n')
  const expectedExcerpts = locations.map((location, index) => {
    const { from, to } = location
    assert.ok(from >= 1 && from <= to && from <= exampleLines.length)
    if (personalV4) assert.ok(to <= exampleLines.length)
    const text = exampleLines.slice(from - 1, to).join('\n')
    if (personalV4) assert.equal((text.match(/<table>/gu) ?? []).length, (text.match(/<\/table>/gu) ?? []).length)
    if (selections) {
      const normalized = sourceKey(text)
      assert.ok(normalized.includes(sourceKey(selections[index].start)), 'Starting anchor for ' + location.legacyLines)
      assert.ok(normalized.includes(sourceKey(selections[index].end)), 'Ending anchor for ' + location.legacyLines)
    }
    return { ...location, text }
  })
  if (personalV4) {
    assert.match(relations, /<table>[\s\S]*?<\/table>/u)
    assert.match(expectedExcerpts.find(excerpt => excerpt.legacyLines[0] === 3025).text, /13\) 궁합 보는 법/u)
  }
  const manuscript = { greeting: '안녕, 루네야.\n\n반가워.\n\n네 이야기를 들려줄게.', chapters: Array.from({ length: 7 }, (_, i) => ({
    id: String(i + 1), subtitle: '이야기', paragraphs: i === 3
      ? ['아버지와의 인연', '어머니와의 인연', '자식과의 인연']
      : i === 6 ? ['2020년 8월 ~ 2030년 8월', '2026년 11월 7일 ~ 2026년 12월 7일', '2026년 12월 1일',
        '루네가 전하는 너의 이야기였어.'] : ['모의 원고야.'],
  })) }
  const ruleReview = reviewRules.map(rule => ({ rule, status: 'applied', basis: '모의 근거', finding: '모의 판단' }))
  const summary = ruleReview.findIndex(({ rule }) => rule === (personalV4 ? '12' : 'R-06'))
  assert.ok(summary >= 0)
  assert.equal(validateReview(ruleReview.filter((_, index) => index !== summary)), false)
  assert.equal(validateReview(ruleReview.with(summary, { ...ruleReview[summary], status: 'not_applicable' })), false)
  assert.equal(validateReview([...ruleReview.slice(0, -1), ruleReview[0]]), false)
  const response = output => ({ status: 'completed', output: [{ type: 'message',
    content: [{ type: 'output_text', text: JSON.stringify(output) }] }] })
  assert.deepEqual(personalManuscriptIssues(manuscript, 'ko'), [])
  const changed = structuredClone(manuscript)
  changed.chapters[3].paragraphs[2] = '자녀와의 인연'
  changed.chapters[6].paragraphs[0] = '2020년 8월 30일 ~ 2030년 8월 30일'
  changed.chapters[0].paragraphs[0] = '용신은 지지에서 힘을 얻어.'
  assert.deepEqual(new Set(personalManuscriptIssues(changed, 'ko')),
    new Set(['family_headings', 'astrology_terminology', 'period_granularity', 'period_headings']))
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
    assert.equal(wire.instructions.includes('v1.2.1'), product === 'compatibility' || !personalV4)
    assert.equal(wire.text.format.schema.required.includes('ruleReview'), product === 'single-premium')
    assert.equal(decoded.sources.length, product === 'compatibility' ? 10 : 9)
    assert.ok(decoded.sources.every(source => source.text?.length > 100 || source.excerpts?.every(excerpt => excerpt.text.length > 100)))
    assert.deepEqual(decoded.sources.find(source => source.path === 'primary/07-사주풀이예시.md').excerpts, expectedExcerpts)
    assert.equal(normalizeLines(decoded.sources.find(source => source.path === 'primary/06-합충형파해.md').text),
      normalizeLines(relations))
    assert.doesNotMatch(wire.instructions + wire.input, /FILUNE_삼주_궁합_판단_규칙|FILUNE_60일주_01-60/u)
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
        if (product === 'compatibility' || !personalV4) {
          assert.ok(scope.branch.relations.every(({ kind }) => !['break', 'harm', 'wonjin'].includes(kind)))
          assert.ok(scope.branch.relations.every(relation => relation.participants.every(id => branchIds.has(id))))
          assert.ok(scope.branch.directedActions.every(path => branchIds.has(path.source) && branchIds.has(path.target)))
        } else {
          assert.deepEqual(Object.keys(scope).sort(), [
            'branches', ...(scope.period ? ['period'] : []), 'scope', 'stages', 'stems',
          ])
          assert.ok(scope.branches.every(({ hidden }) => hidden.some(item => item.role === 'main')))
          assert.deepEqual(scope.stages.map(stage => stage.stem), scope.stems.map(stem => stem.id))
        }
      }
    }
    const body = JSON.stringify(wire)
    assert.ok(Buffer.byteLength(body) < 2_000_000)
    console.log(product, Buffer.byteLength(body), 'bytes')
  }
  const unknownTime = buildRouterRequest('offline', 'single-premium', {
    ...input, birth: { ...birth, time: { known: false } }, locale: 'en',
  })
  const { facts: unknownTimeFacts } = JSON.parse(unknownTime.input)
  assert.notEqual(unknownTimeFacts.calendar.time.status, 'confirmed')
  assert.ok(unknownTimeFacts.current.every(scope => scope.stems.every(stem => stem.position !== 'time')))
  if (personalV4) assert.ok(unknownTime.instructions.includes('FILUNE 고객용 개인 종합 통변 집필 기준'))

  const { openAIReadingProvider } = await vite.ssrLoadModule('/src/server/openAIReading.ts')
  const openAI = openAIReadingProvider({ OPENAI_API_KEY: 'offline', FILUNE_READING_MODEL: 'offline' })
  const originalFetch = globalThis.fetch
  let apiOutput = { ...manuscript, ruleReview }
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/responses')
      const sent = JSON.parse(options.body)
      assert.equal(normalizeLines(sent.instructions), personalInstructions)
      assert.ok(sent.text.format.schema.required.includes('ruleReview'))
      return Response.json({ id: 'offline', model: 'offline', ...response(apiOutput),
        usage: { input_tokens: 0, output_tokens: 0 } })
    }
    const accepted = await openAI.request('single-premium', input)
    assert.deepEqual(accepted.output, manuscript)
    assert.deepEqual(accepted.ruleReview, ruleReview)
    apiOutput = { ...manuscript, ruleReview: ruleReview.slice(0, -1) }
    const rejectedReview = await openAI.request('single-premium', input)
    assert.equal(rejectedReview.output, undefined)
    assert.deepEqual(rejectedReview.issues, ['rule_review_missing'])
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
  for (const [id, promptVersion] of [['single', personalVersion], ['pair', compatibilityVersion]]) {
    const { audit } = db.prepare('SELECT audit FROM paid_readings WHERE purchase_id = ?').get(id)
    assert.equal(JSON.parse(audit).metadata.promptVersion, promptVersion)
  }
  console.log('LAB v4.1 source checks passed')
  console.log(`Offline Worker requests (${personalVersion}, ${compatibilityVersion}), entitlement, lease, publication and reread passed`)
} finally {
  db.close()
  await vite.close()
}
