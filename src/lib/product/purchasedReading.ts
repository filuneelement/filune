export type PublishedReading = {
  locale: 'ko' | 'ja' | 'en'
  referenceTime: string
  greeting: string
  chapters: { id: string; subtitle: string; paragraphs: string[] }[]
}

export async function readPurchasedResult(id: string, product?: 'single-premium' | 'compatibility', generate = false): Promise<PublishedReading | undefined> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new TypeError('Invalid purchase ID')
  const response = await fetch('/api/paid-reading/' + encodeURIComponent(id) + (product ? '?product=' + product : ''), {
    method: generate ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
  })
  if (!response.ok) throw new Error('Purchased reading unavailable')
  const result = await response.json() as { status: string; reading?: PublishedReading }
  return result.status === 'published' ? result.reading : undefined
}
