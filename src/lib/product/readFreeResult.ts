import type { Locale } from '../../i18n'
import type { FreeReading, ReadingRequest } from './reading'

declare global {
  interface Window {
    filuneReadingAd?: {
      show(kind: ReadingRequest['kind'], locale: Locale): Promise<string | null>
    }
  }
}

type ReadingStatus = 'ad_unavailable' | 'ad_required' | 'birth_time_required' | 'unavailable'

export class ReadingAccessError extends Error {
  readonly status: ReadingStatus

  constructor(status: ReadingStatus) {
    super(status)
    this.status = status
  }
}

async function requestResult(input: ReadingRequest, adProof?: string) {
  const response = await fetch('/api/reading', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify({ ...input, adProof }),
  })
  return await response.json() as { status: 'published' | ReadingStatus; reading?: FreeReading }
}

export async function readFreeResult(input: ReadingRequest): Promise<FreeReading> {
  const ads = window.filuneReadingAd
  if (!ads) throw new ReadingAccessError('ad_unavailable')
  const available = await requestResult(input)
  if (available.status !== 'ad_required') throw new ReadingAccessError(available.status === 'published' ? 'unavailable' : available.status)

  const proof = await ads.show(input.kind, input.locale).catch(() => { throw new ReadingAccessError('ad_unavailable') })
  if (!proof) throw new ReadingAccessError('ad_required')

  const result = await requestResult(input, proof)
  if (result.status === 'published' && result.reading) return result.reading
  throw new ReadingAccessError(result.status === 'published' ? 'unavailable' : result.status)
}
