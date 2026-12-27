import type { Locale } from '../../i18n'
import { readFreeResult } from './readFreeResult'
import type { CompatibilityRelationship, ReadingPerson, ReadingRequest } from './reading'

type Statement = { text: string; provenanceRefs: readonly string[]; periods?: readonly { intervalLabel?: string; within?: string }[] }
export type CompatibilityCustomerResult = {
  headline?: string
  intro?: readonly string[]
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
  readonly first: ReadingPerson
  readonly second: ReadingPerson
  readonly relationship?: CompatibilityRelationship
  readonly locale: Locale
  readonly referenceTime: string
  readonly customerResult: CompatibilityCustomerResult
}


export async function prepareCompatibilityProductResult(input: Extract<ReadingRequest, { kind: 'compatibility' }>): Promise<CompatibilityProductResult> {
  const reading = await readFreeResult(input)
  return { kind: 'compatibility', locale: reading.locale, referenceTime: reading.referenceTime,
    customerResult: { headline: reading.greeting, intro: reading.intro, timeline: [], sections: reading.chapters.map(chapter => ({
      key: chapter.id, heading: `${chapter.id}. ${chapter.subtitle}`,
      statements: chapter.paragraphs.map(text => ({ text, provenanceRefs: [] })),
    })) } }
}
