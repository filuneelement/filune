import type { Locale } from '../../i18n'
import type { BirthInput } from '../canonical/types'

export const compatibilityRelationships = ['lovers', 'friends', 'workplace'] as const
export type CompatibilityRelationship = typeof compatibilityRelationships[number]
export type ReadingPerson = { readonly birth: BirthInput; readonly name?: string }

export type ReadingRequest = { readonly locale: Locale } & (
  | { readonly kind: 'personal'; readonly birth: BirthInput }
  | { readonly kind: 'compatibility'; readonly first: ReadingPerson; readonly second: ReadingPerson;
    readonly relationship: CompatibilityRelationship }
)

export type FixedManuscript = {
  greeting: string
  intro?: string[]
  chapters: { id: string; subtitle: string; paragraphs: string[] }[]
}

export type FreeReading = FixedManuscript & { locale: Locale; referenceTime: string }
