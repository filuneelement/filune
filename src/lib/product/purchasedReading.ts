import type { ReadingV2 } from './readingV2'
import type { FixedManuscript } from './reading'

export type PublishedReading = {
  locale: 'ko' | 'ja' | 'en'
  referenceTime: string
} & (ReadingV2 | FixedManuscript)

export async function readPurchasedResult(id: string): Promise<PublishedReading | undefined> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new TypeError('Invalid purchase ID')
  const response = await fetch('/api/paid-reading/' + encodeURIComponent(id), {
    credentials: 'same-origin', cache: 'no-store',
  })
  if (!response.ok) throw new Error('Purchased reading unavailable')
  const result = await response.json() as { status: string; reading?: PublishedReading }
  return result.status === 'published' ? result.reading : undefined
}
