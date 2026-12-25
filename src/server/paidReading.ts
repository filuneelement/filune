import type { ReadingDatabase } from './fixedManuscripts'

interface Env {
  FILUNE_READINGS?: ReadingDatabase
  FILUNE_PURCHASES?: { fetch(request: Request): Promise<Response> }
}
type Entitlement = { purchaseId: string; ownerId: string; product: string; paid: boolean }

const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
})

export async function servePaidReading(request: Request, env: Env) {
  const url = new URL(request.url)
  const id = /^\/api\/paid-reading\/([A-Za-z0-9_-]{1,128})$/.exec(url.pathname)?.[1]
  if (!id) return json({ status: 'not_found' }, 404)
  if (request.method !== 'GET') return json({ status: 'method_not_allowed' }, 405)
  if (!env.FILUNE_READINGS || !env.FILUNE_PURCHASES) return json({ status: 'unavailable' }, 503)
  const db = env.FILUNE_READINGS
  const headers = new Headers()
  for (const key of ['Cookie', 'Authorization']) {
    const value = request.headers.get(key)
    if (value) headers.set(key, value)
  }
  if ([...headers].length === 0) return json({ status: 'unauthorized' }, 401)

  try {
    const auth = await env.FILUNE_PURCHASES.fetch(new Request('https://filune-purchases/internal/entitlements/' + id, { headers }))
    if ([401, 403, 404].includes(auth.status)) return json({ status: 'not_found' }, 404)
    if (!auth.ok) return json({ status: 'unavailable' }, 503)
    const entitlement = await auth.json() as Entitlement
    if (entitlement.purchaseId !== id || !entitlement.ownerId || entitlement.paid !== true
      || !['single-premium', 'compatibility'].includes(entitlement.product)) return json({ status: 'not_found' }, 404)
    const requestedProduct = url.searchParams.get('product')
    if (requestedProduct && requestedProduct !== entitlement.product) return json({ status: 'not_found' }, 404)
    const published = await db.prepare("SELECT published FROM paid_readings WHERE purchase_id = ? AND owner_id = ? AND status = 'published'")
      .bind(id, entitlement.ownerId).first<{ published: string | null }>()
    return published?.published
      ? json({ status: 'published', reading: JSON.parse(published.published) })
      : json({ status: 'not_found' }, 404)
  } catch {
    return json({ status: 'unavailable' }, 503)
  }
}
