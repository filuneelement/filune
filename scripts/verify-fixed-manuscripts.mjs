import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'vite'
import { parsePersonal, readManuscript } from './prepare-fixed-manuscripts.mjs'

const lab = new URL('../FILUNE-JUDGMENT-LAB/', import.meta.url)
for (const locale of ['ko', 'en', 'ja']) {
  const folder = new URL(locale + '/day-pillars/', lab)
  const [name] = (await readdir(folder)).filter(file => /^FILUNE_60일주_01-60_.*_최종확정본\.md$/u.test(file))
  assert.equal(parsePersonal(await readManuscript(new URL(name, folder)), name).length, 60)
}
const db = new DatabaseSync(':memory:')
for (const migration of ['0001_paid_readings.sql', '0003_fixed_manuscripts.sql']) {
  db.exec(await readFile(new URL('../migrations/' + migration, import.meta.url), 'utf8'))
}
const catalog = process.argv[2] ?? new URL('../fixed-manuscripts.private.sql', import.meta.url)
const sql = await readFile(catalog, 'utf8')
db.exec('BEGIN')
for (const line of sql.trimEnd().split('\n')) db.exec(line)
db.exec('COMMIT')
const counts = db.prepare(`SELECT count(*) AS total, count(NULLIF(body, 'null')) AS published
  FROM fixed_manuscripts WHERE release_id = (SELECT release_id FROM fixed_manuscript_release WHERE singleton = 1)
    AND kind = ? AND locale = ? AND relationship = ?`)
const manuscript = db.prepare(`SELECT body FROM fixed_manuscripts
  WHERE release_id = (SELECT release_id FROM fixed_manuscript_release WHERE singleton = 1)
    AND kind = ? AND locale = ? AND relationship = ? AND lookup_key = ?`)
const select = (...key) => JSON.parse(manuscript.get(...key).body)
const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' })
try {
  const { default: worker } = await vite.ssrLoadModule('/src/server/worker.ts')
  const { readFreeResult } = await vite.ssrLoadModule('/src/lib/product/readFreeResult.ts')
  const birth = (month, day) => ({ date: { year: 1990, month, day }, time: { known: true, value: { hour: 12, minute: 0 } }, timeCorrectionMode: 'none' })
  // 1990-02-19 is day 52, month 03. Both 1990-05-23 and 1990-01-23 are day 25, in months 06 and 02 respectively.
  const firstBirth = birth(2, 19)
  const secondBirth = birth(5, 23)
  const compatibility = { kind: 'compatibility', first: { birth: firstBirth, name: '가람' },
    second: { birth: secondBirth, name: '하나' }, relationship: 'friends', locale: 'ko' }
  const personal = { kind: 'personal', birth: firstBirth, locale: 'ko' }

  let purchaseChecks = 0
  let adChecks = 0
  const approved = new Map([['ko-personal', 'personal']])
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
  const publish = async input => {
    const proof = 'compatibility:' + adChecks
    approved.set(proof, 'compatibility')
    const response = await post(input, proof)
    assert.equal(response.status, 200)
    const { reading } = await response.json()
    assert.equal(reading.locale, input.locale)
    assert.doesNotMatch(JSON.stringify(reading), /\{\{[AB]\}\}/u)
    assert.deepEqual(await (await post(input, proof)).json(), { status: 'ad_required' })
    return reading
  }
  for (const locale of ['ko', 'en', 'ja']) {
    assert.deepEqual({ ...counts.get('personal', locale, '') }, { total: 60, published: 60 })
    for (const relationship of ['lovers', 'friends', 'workplace']) {
      assert.deepEqual({ ...counts.get('compatibility-day', locale, relationship) }, { total: 1830, published: 1830 })
      assert.deepEqual({ ...counts.get('compatibility-month', locale, relationship) }, { total: 78, published: 39 })
      const day = select('compatibility-day', locale, relationship, '25-52')
      const month = select('compatibility-month', locale, relationship, '03-06')
      assert.equal(select('compatibility-month', locale, relationship, '02-03'), null)
      const input = { ...compatibility, locale, relationship }
      const inserted = await publish(input)
      const omitted = await publish({ ...input, second: { ...input.second, birth: birth(1, 23) } })
      assert.equal(inserted.greeting, day.greeting)
      assert.deepEqual(inserted.chapters.map(chapter => chapter.id),
        Array.from({ length: day.chapters.length + 1 }, (_, index) => String(index + 1)))
      assert.deepEqual(inserted.chapters[2], month)
      assert.deepEqual(omitted.chapters.map(chapter => [chapter.id, chapter.subtitle]),
        day.chapters.map(chapter => [chapter.id, chapter.subtitle]))
      assert.deepEqual(inserted.chapters.filter((_, index) => index !== 2).map(chapter => chapter.paragraphs),
        omitted.chapters.map(chapter => chapter.paragraphs))
      const reversed = await publish({ ...input, first: input.second, second: input.first })
      assert.deepEqual(reversed.chapters, inserted.chapters)
      if (locale === 'ko' && relationship === 'friends') {
        assert.match(inserted.chapters[0].paragraphs.join('\n'), /하나는/u)
        assert.match(inserted.chapters[0].paragraphs.join('\n'), /가람은/u)
      }
    }
  }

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
    assert.equal((await readFreeResult(personal)).greeting, select('personal', 'ko', '', '乙卯').greeting)
    assert.deepEqual(adSequence, ['availability', 'ad', 'result'])
  } finally {
    globalThis.fetch = originalFetch
    delete globalThis.window
  }
  assert.equal(purchaseChecks, 0)
  assert.equal(db.prepare('SELECT count(*) AS count FROM paid_readings').get().count, 0)

  const saved = { locale: 'ja', greeting: 'Saved purchase', chapters: [{ id: '1', subtitle: 'Saved chapter', paragraphs: ['Saved copy'] }] }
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
