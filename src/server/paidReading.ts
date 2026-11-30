import { buildReadingEvidence, type PaidReadingInput } from '../lib/reading/hybrid/evidence'
import { generateReading, promptVersion, type Provider } from '../lib/reading/hybrid/generate'
import { openAIReadingProvider, type ReadingProviderEnv } from './openAIReading'

interface Statement {
  bind(...values: (string | number)[]): Statement
  first<T>(): Promise<T | null>
  run(): Promise<{ meta: { changes: number } }>
}
interface Env extends ReadingProviderEnv {
  FILUNE_READINGS?: { prepare(sql: string): Statement }
  FILUNE_PURCHASES?: { fetch(request: Request): Promise<Response> }
}
type Entitlement = { purchaseId: string; ownerId: string; product: string; paid: boolean; input: PaidReadingInput }
type Job = { status: string; published: string | null; reading_input: string; lease_until: number | null; runs: number }

const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
})
const generationLeaseMs = 12 * 60_000

export async function servePaidReading(request: Request, env: Env, makeProvider: () => Provider = () => openAIReadingProvider(env)) {
  const url = new URL(request.url)
  const id = /^\/api\/paid-reading\/([A-Za-z0-9_-]{1,128})$/.exec(url.pathname)?.[1]
  if (!id) return json({ status: 'not_found' }, 404)
  if (!['GET', 'POST'].includes(request.method)) return json({ status: 'method_not_allowed' }, 405)
  if (request.method === 'POST' && request.headers.get('Origin') !== url.origin) return json({ status: 'forbidden' }, 403)
  if (!env.FILUNE_READINGS || !env.FILUNE_PURCHASES) return json({ status: 'unavailable' }, 503)
  const db = env.FILUNE_READINGS
  const headers = new Headers()
  for (const key of ['Cookie', 'Authorization']) {
    const value = request.headers.get(key)
    if (value) headers.set(key, value)
  }
  if ([...headers].length === 0) return json({ status: 'unauthorized' }, 401)
  try {
    const auth = await env.FILUNE_PURCHASES.fetch(new Request(`https://filune-purchases/internal/entitlements/${id}`, { headers }))
    if ([401, 403, 404].includes(auth.status)) return json({ status: 'not_found' }, 404)
    if (!auth.ok) return json({ status: 'unavailable' }, 503)
    const entitlement = await auth.json() as Entitlement
    if (entitlement.purchaseId !== id || !entitlement.ownerId || entitlement.paid !== true
      || entitlement.product !== 'single-premium') return json({ status: 'not_found' }, 404)
    const owner = entitlement.ownerId
    const read = () => db.prepare('SELECT status, published, reading_input, lease_until, runs FROM paid_readings WHERE purchase_id = ? AND owner_id = ?')
      .bind(id, owner).first<Job>()
    const existing = await read()
    if (existing?.status === 'published' && existing.published) return json({ status: 'published', reading: JSON.parse(existing.published) })
    if (request.method === 'GET') {
      const status = existing?.status === 'generating' && existing.lease_until !== null && existing.lease_until < Date.now()
        ? 'failed' : existing?.status ?? 'pending'
      return json({ status: status === 'failed' && (existing?.runs ?? 0) >= 3 ? 'unavailable' : status })
    }
    const input = existing ? JSON.parse(existing.reading_input) as PaidReadingInput : entitlement.input
    if (!input || !['ko', 'ja', 'en'].includes(input.locale) || !Number.isFinite(Date.parse(input.referenceTime))) {
      return json({ status: 'unavailable' }, 503)
    }
    const provider = makeProvider()
    await db.prepare(`INSERT INTO paid_readings (purchase_id, owner_id, reading_input, status)
      VALUES (?, ?, ?, 'pending') ON CONFLICT(purchase_id) DO NOTHING`).bind(id, owner, JSON.stringify(input)).run()
    const lease = crypto.randomUUID()
    const now = Date.now()
    const lock = await db.prepare(`UPDATE paid_readings SET status = 'generating', lease = ?, lease_until = ?,
      runs = runs + 1 WHERE purchase_id = ? AND owner_id = ? AND runs < 3
      AND (status IN ('pending', 'failed') OR (status = 'generating' AND lease_until < ?))`)
      .bind(lease, now + generationLeaseMs, id, owner, now).run()
    if (!lock.meta.changes) {
      const job = await read()
      return job?.status === 'published' && job.published
        ? json({ status: 'published', reading: JSON.parse(job.published) })
        : json({ status: job?.status ?? 'unavailable' }, job?.status === 'generating' ? 202 : 409)
    }
    try {
      const persisted = await read()
      if (!persisted) throw new Error('Missing reading input')
      const evidence = buildReadingEvidence(JSON.parse(persisted.reading_input))
      const result = await generateReading(evidence, provider)
      const prices = [env.FILUNE_READING_INPUT_USD_PER_MILLION, env.FILUNE_READING_CACHED_INPUT_USD_PER_MILLION,
        env.FILUNE_READING_OUTPUT_USD_PER_MILLION].map(value => value?.trim() ? Number(value) : NaN)
      const estimatedUsd = prices.every(value => Number.isFinite(value) && value >= 0) ? result.usage.reduce((total, item) =>
        total + ((item.inputTokens - item.cachedInputTokens) * prices[0] + item.cachedInputTokens * prices[1]
          + item.outputTokens * prices[2]) / 1_000_000, 0) : null
      const metadata = { promptVersion, provider: provider.name, requestedModel: provider.model, locale: evidence.locale,
        referenceTime: evidence.referenceTime, versions: evidence.versions, usage: result.usage, attempts: result.attempts,
        failures: result.failures, estimatedUsd, prices: estimatedUsd === null ? null : prices, generatedAt: new Date().toISOString(),
        validation: result.status }
      if (result.status === 'validated') {
        const reading = { locale: evidence.locale, referenceTime: evidence.referenceTime, greeting: result.manuscript.greeting,
          chapters: result.manuscript.chapters.map(chapter => ({ id: chapter.id, subtitle: chapter.subtitle,
            paragraphs: chapter.paragraphs.map(paragraph => paragraph.text) })) }
        const usedIds = new Set(result.manuscript.chapters.flatMap(chapter => chapter.paragraphs.flatMap(paragraph => paragraph.evidenceIds)))
        const audit = JSON.stringify({ metadata, manuscript: result.manuscript, characters: result.characters, evidenceUsed: {
          semanticUnits: evidence.semanticUnits.filter(item => usedIds.has(item.id)),
          outcomes: evidence.outcomes.filter(item => usedIds.has(item.id)),
          personality: evidence.personality.natal?.facts.filter(item => usedIds.has(item.id)),
          decisions: evidence.scopes.flatMap(scope => scope.actualFunctions.filter(item => usedIds.has(item.relationFactId))),
          intents: evidence.scopes.flatMap(scope => scope.periodIntent && usedIds.has(scope.periodIntent.candidateId) ? [scope.periodIntent] : []),
        } })
        const published = await db.prepare(`UPDATE paid_readings SET status = 'published', published = ?, audit = ?,
          attempt_history = json_insert(attempt_history, '$[#]', json(?)), published_at = ?, lease = NULL, lease_until = NULL
          WHERE purchase_id = ? AND owner_id = ? AND lease = ?`)
          .bind(JSON.stringify(reading), audit, JSON.stringify(metadata), new Date().toISOString(), id, owner, lease).run()
        return published.meta.changes ? json({ status: 'published', reading }) : json({ status: 'generating' }, 202)
      }
      await fail(JSON.stringify(metadata))
    } catch {
      await fail(JSON.stringify({ validation: 'failed', reason: 'reading_execution_error' }))
    }
    return json({ status: 'failed' }, 502)

    async function fail(audit: string) {
      await db.prepare(`UPDATE paid_readings SET status = 'failed', audit = ?,
        attempt_history = json_insert(attempt_history, '$[#]', json(?)), lease = NULL, lease_until = NULL
        WHERE purchase_id = ? AND owner_id = ? AND lease = ?`).bind(audit, audit, id!, owner, lease).run()
    }
  } catch {
    return json({ status: 'unavailable' }, 503)
  }
}
