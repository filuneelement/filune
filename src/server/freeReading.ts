import { isBirthInput, isRecord } from '../lib/canonical/validateBirthInput'
import { compatibilityRelationships, type ReadingPerson, type ReadingRequest } from '../lib/product/reading'
import { lookupCompatibility, lookupPersonal, type ReadingDatabase } from './fixedManuscripts'

interface Env {
  FILUNE_READINGS?: ReadingDatabase
  FILUNE_ADS?: { fetch(request: Request): Promise<Response> }
}

function isPerson(value: unknown): value is ReadingPerson {
  return isRecord(value) && isBirthInput(value.birth)
    && (value.name === undefined || (typeof value.name === 'string' && value.name.length <= 40))
}

function isReadingRequest(value: unknown): value is ReadingRequest {
  if (!isRecord(value) || (value.locale !== 'ko' && value.locale !== 'en' && value.locale !== 'ja')) return false
  if (value.kind === 'personal') return isBirthInput(value.birth)
  return value.kind === 'compatibility' && compatibilityRelationships.some(group => group === value.relationship)
    && isPerson(value.first) && isPerson(value.second)
}

const json = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
})

export async function serveFreeReading(request: Request, env: Env) {
  if (request.method !== 'POST') return json({ status: 'method_not_allowed' }, 405)
  if (request.headers.get('Origin') !== new URL(request.url).origin) return json({ status: 'forbidden' }, 403)
  if (!env.FILUNE_ADS) return json({ status: 'ad_unavailable' }, 503)
  if (!env.FILUNE_READINGS) return json({ status: 'unavailable' }, 503)

  const body: unknown = await request.json().catch(() => undefined)
  if (!isReadingRequest(body)) return json({ status: 'invalid_input' }, 400)
  const proof: unknown = 'adProof' in body ? body.adProof : undefined
  if (proof !== undefined && (typeof proof !== 'string' || !proof.trim() || proof.length > 4096)) {
    return json({ status: 'ad_required' }, 428)
  }
  try {
    const selected = body.kind === 'personal' ? await lookupPersonal(env.FILUNE_READINGS, body.birth, body.locale)
      : await lookupCompatibility(env.FILUNE_READINGS, body)
    if (selected.status === 'birth_time_required') return json({ status: selected.status }, 422)
    if (selected.status !== 'published') return json({ status: 'unavailable' }, 503)
    if (!proof) return json({ status: 'ad_required' }, 428)

    const headers = new Headers({ 'Content-Type': 'application/json' })
    const cookie = request.headers.get('Cookie')
    if (cookie) headers.set('Cookie', cookie)
    const verified = await env.FILUNE_ADS.fetch(new Request('https://filune-ads/internal/completed-reading', {
      method: 'POST', headers, body: JSON.stringify({ proof, kind: body.kind }),
    }))
    if ([401, 403, 404, 409, 410, 422].includes(verified.status)) return json({ status: 'ad_required' }, 428)
    if (!verified.ok) return json({ status: 'ad_unavailable' }, 503)
    const completion = await verified.json() as { completed?: unknown }
    if (completion.completed !== true) return json({ status: 'ad_required' }, 428)

    return json({ status: 'published', reading: {
      ...selected.manuscript, locale: body.locale, referenceTime: new Date().toISOString(),
    } })
  } catch {
    return json({ status: 'unavailable' }, 503)
  }
}
