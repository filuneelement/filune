import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'vite'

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
  for (const [product, payload] of [['single-premium', input], ['compatibility', pair]]) {
    const wire = buildRouterRequest('offline-model-placeholder', product, payload)
    const decoded = JSON.parse(wire.input)
    assert.ok(wire.instructions.includes('v1.2.1'))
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
      for (const scope of scopes) {
        const branchIds = new Set(scope.branches.map(branch => branch.id))
        assert.ok(scope.branch.relations.every(relation => relation.participants.every(id => branchIds.has(id))))
        assert.ok(scope.branch.directedActions.every(path => branchIds.has(path.source) && branchIds.has(path.target)))
      }
    }
    const body = JSON.stringify(wire)
    assert.ok(Buffer.byteLength(body) < 2_000_000)
    await writeFile(new URL(product + '-request.synthetic.json', output), body + '\n')
    console.log(product, Buffer.byteLength(body), 'bytes')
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
