import type { BirthInput } from '../canonical/types'
import { readPurchasedResult } from './purchasedReading'
import type { Locale } from '../../i18n'

export type CompatibilityPersonInput = {
  readonly name?: string
  readonly birth: BirthInput
}

export type PrepareCompatibilityProductInput = {
  readonly first: CompatibilityPersonInput
  readonly second: CompatibilityPersonInput
  readonly locale: Locale
  readonly relationshipStatus?: 'single' | 'dating' | 'partnered' | 'married'
  readonly referenceTime?: string
}


type Statement = { text: string; provenanceRefs: readonly string[]; periods?: readonly { intervalLabel?: string; within?: string }[] }
export type CompatibilityCustomerResult = {
  headline?: string
  sections: readonly { key: string; heading: string; statements: readonly Statement[] }[]
  timeline: readonly { temporal: string; heading: string; within?: string; provenanceRefs: readonly string[]; statements: readonly Statement[] }[]
}
export type CompatibilityProductResult = {
  readonly kind: 'compatibility'
  readonly locale: Locale
  readonly referenceTime: string
  readonly customerResult: CompatibilityCustomerResult
}

export type CompatibilityRouteHistoryData = {
  readonly version: 1
  readonly kind: 'compatibility'
  readonly first: CompatibilityPersonInput
  readonly second: CompatibilityPersonInput
  readonly relationshipStatus?: 'single' | 'dating' | 'partnered' | 'married'
  readonly locale: Locale
  readonly referenceTime: string
  readonly customerResult: CompatibilityCustomerResult
}


export async function prepareCompatibilityProductResult(input: PrepareCompatibilityProductInput): Promise<CompatibilityProductResult> {
  const id = new URLSearchParams(window.location.search).get('purchaseId')
  if (!id) throw new Error('Compatibility purchase ID required')
  const reading = await readPurchasedResult(id, 'compatibility', true)
  if (!reading) throw new Error('Compatibility reading pending')
  return { kind: 'compatibility', locale: input.locale, referenceTime: reading.referenceTime,
    customerResult: { headline: reading.greeting, timeline: [], sections: reading.chapters.map((chapter, index) => ({
      key: String(index), heading: chapter.subtitle,
      statements: chapter.paragraphs.map(text => ({ text, provenanceRefs: [] })),
    })) } }
}
