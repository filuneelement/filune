import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'vite'
import { parseDayPairs, parseMonthBranches, parsePersonal, readManuscript } from './prepare-fixed-manuscripts.mjs'

const lab = new URL('../FILUNE-JUDGMENT-LAB/', import.meta.url)
for (const locale of ['ko', 'en', 'ja']) {
  const folder = new URL(locale + '/day-pillars/', lab)
  const [name] = (await readdir(folder)).filter(file => /^FILUNE_60일주_01-60_.*_최종확정본\.md$/u.test(file))
  assert.equal(parsePersonal(await readManuscript(new URL(name, folder)), name).length, 60)
}
for (const [relationship, label] of [['lovers', '연인'], ['friends', '친구'], ['workplace', '직장']]) {
  const folder = new URL('ko/compatibility/' + relationship + '/', lab)
  const files = await readdir(folder)
  const day = files.includes('day-pairs.md') ? 'day-pairs.md' : 'FILUNE_궁합_' + label + '_KO.md'
  const month = files.includes('month-branches.md') ? 'month-branches.md' : 'FILUNE_궁합_' + label + '_월지_KO_39종.md'
  const dayRows = parseDayPairs(await readManuscript(new URL(day, folder)), relationship, day)
  const monthRows = parseMonthBranches(await readManuscript(new URL(month, folder)), month)
  assert.equal(dayRows.length, 1830)
  assert.equal(monthRows.length, 78)
  assert.equal(monthRows.filter(row => row.body !== null).length, 39)
}

const db = new DatabaseSync(':memory:')
for (const migration of ['0001_paid_readings.sql', '0003_fixed_manuscripts.sql']) {
  db.exec(await readFile(new URL('../migrations/' + migration, import.meta.url), 'utf8'))
}
db.exec("INSERT INTO fixed_manuscript_release VALUES (1, 'test')")
const insert = db.prepare("INSERT INTO fixed_manuscripts VALUES ('test', ?, ?, ?, ?, ?)")
const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }, appType: 'custom' })
try {
  const { default: worker } = await vite.ssrLoadModule('/src/server/worker.ts')
  const { readFreeResult } = await vite.ssrLoadModule('/src/lib/product/readFreeResult.ts')
  const { calculateEightChar } = await vite.ssrLoadModule('/src/lib/calculateEightChar.ts')
  const birth = (month, day) => ({ date: { year: 1990, month, day }, time: { known: true, value: { hour: 12, minute: 0 } }, timeCorrectionMode: 'none' })
  const firstBirth = birth(2, 19)
  const secondBirth = birth(3, 23)
  const pillars = [firstBirth, secondBirth].map(value => calculateEightChar({ ...value.date, ...value.time.value }))
  const stems = '甲乙丙丁戊己庚辛壬癸'
  const branches = '子丑寅卯辰巳午未申酉戌亥'
  const days = Array.from({ length: 60 }, (_, index) => stems[index % 10] + branches[index % 12])
  const dayIds = pillars.map(pillar => days.indexOf(pillar.day) + 1)
  const pair = ids => ids.toSorted((a, b) => a - b).map(value => String(value).padStart(2, '0')).join('-')
  const dayKey = pair(dayIds)
  const monthKey = pair(pillars.map(pillar => branches.indexOf(pillar.month[1]) + 1))
  const compatibility = { kind: 'compatibility', first: { birth: firstBirth, name: '가람' },
    second: { birth: secondBirth, name: '하나' }, relationship: 'friends', locale: 'en' }
  const personal = { kind: 'personal', birth: firstBirth, locale: 'ko' }
  const chapters = [1, 2, 3].map(id => ({ id: String(id), subtitle: 'Chapter ' + id, paragraphs: ['{{A}} / {{B}}'] }))
  for (const locale of ['en', 'ja']) {
    insert.run('compatibility-day', locale, 'friends', dayKey, JSON.stringify({ greeting: locale, chapters }))
    insert.run('compatibility-month', locale, 'friends', monthKey,
      locale === 'en' ? JSON.stringify({ subtitle: 'Month', paragraphs: ['Month copy'] }) : 'null')
  }
  insert.run('personal', 'ko', '', pillars[0].day, JSON.stringify({ greeting: '한국어 성향', chapters: [] }))

  let purchaseChecks = 0
  let adChecks = 0
  const approved = new Map([['en-compatibility', 'compatibility'], ['ja-compatibility', 'compatibility'], ['ko-personal', 'personal']])
  const env = {
    ASSETS: { fetch: () => new Response('asset') },
    FILUNE_READINGS: {
      prepare(sql) {
        const statement = db.prepare(sql)
        return { bind(...args) { return { first: async () => statement.get(...args) } } }
      },
    },
    FILUNE_ADS: { async fetch(request) {
      adChecks++
      const body = await request.json()
      assert.deepEqual(Object.keys(body).sort(), ['kind', 'proof'])
      const completed = approved.get(body.proof) === body.kind
      if (completed) approved.delete(body.proof)
      return Response.json({ completed })
    } },
    FILUNE_PURCHASES: { async fetch(request) {
      purchaseChecks++
      const purchaseId = new URL(request.url).pathname.split('/').at(-1)
      return Response.json({ purchaseId, ownerId: 'owner', paid: true, product: 'compatibility' })
    } },
  }
  const origin = 'https://filune.test'
  const post = (input, proof, settings = env, requestOrigin = origin) => worker.fetch(new Request(origin + '/api/reading', {
    method: 'POST', headers: { Origin: requestOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, adProof: proof }),
  }), settings)
  assert.equal((await post(compatibility, undefined, env, 'https://example.test')).status, 403)
  assert.equal((await post(personal, undefined, { ...env, FILUNE_ADS: undefined })).status, 503)
  assert.deepEqual(await (await post(compatibility)).json(), { status: 'ad_required' })
  assert.equal(adChecks, 0)
  assert.deepEqual(await (await post(compatibility, 'invalid')).json(), { status: 'ad_required' })
  const { reading } = await (await post(compatibility, 'en-compatibility')).json()
  assert.equal(reading.locale, 'en')
  assert.deepEqual(reading.chapters.map(chapter => chapter.subtitle), ['Chapter 1', 'Chapter 2', 'Month', 'Chapter 3'])
  assert.equal(reading.chapters[0].paragraphs[0], dayIds[0] < dayIds[1] ? '가람 / 하나' : '하나 / 가람')
  assert.deepEqual(await (await post(compatibility, 'en-compatibility')).json(), { status: 'ad_required' })
  const reverse = { ...compatibility, locale: 'ja', first: compatibility.second, second: compatibility.first }
  const japanese = (await (await post(reverse, 'ja-compatibility')).json()).reading
  assert.equal(japanese.chapters.length, 3)
  assert.equal(japanese.chapters[0].paragraphs[0], reading.chapters[0].paragraphs[0])
  assert.equal((await post({ ...compatibility, relationship: 'workplace' })).status, 503)

  const originalFetch = globalThis.fetch
  const adSequence = []
  try {
    globalThis.window = { filuneReadingAd: { async show(kind, locale) {
      adSequence.push('ad')
      assert.equal(kind, 'personal')
      assert.equal(locale, 'ko')
      return 'ko-personal'
    } } }
    globalThis.fetch = async (path, options) => {
      assert.equal(path, '/api/reading')
      const { adProof } = JSON.parse(options.body)
      adSequence.push(adProof ? 'result' : 'availability')
      const headers = new Headers(options.headers)
      headers.set('Origin', origin)
      return worker.fetch(new Request(origin + path, { ...options, headers }), env)
    }
    assert.equal((await readFreeResult(personal)).greeting, '한국어 성향')
    assert.deepEqual(adSequence, ['availability', 'ad', 'result'])
  } finally {
    globalThis.fetch = originalFetch
    delete globalThis.window
  }
  assert.equal(purchaseChecks, 0)
  assert.equal(db.prepare('SELECT count(*) AS count FROM paid_readings').get().count, 0)

  const saved = { locale: 'ja', greeting: 'Saved purchase', chapters }
  db.prepare("INSERT INTO paid_readings (purchase_id, owner_id, reading_input, status, published) VALUES ('old', 'owner', '{}', 'published', ?)")
    .run(JSON.stringify(saved))
  const legacy = (id, options) => worker.fetch(new Request(origin + '/api/paid-reading/' + id, options), env)
  assert.equal((await legacy('old')).status, 401)
  assert.equal((await legacy('old', { method: 'POST' })).status, 405)
  assert.deepEqual(await (await legacy('old', { headers: { Cookie: 'test=1' } })).json(), { status: 'published', reading: saved })
  assert.equal((await legacy('unpublished', { headers: { Cookie: 'test=1' } })).status, 404)
  assert.equal((await worker.fetch(new Request(origin + '/'), env)).status, 200)
  console.log('Fixed manuscripts, free reading after ads, and retrieval of past purchases verified.')
} finally {
  await vite.close()
  db.close()
}
