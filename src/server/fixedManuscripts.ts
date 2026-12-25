import { calculateEightChar, calculateEightCharWithoutBirthTime } from '../lib/calculateEightChar'
import type { BirthInput } from '../lib/canonical/types'
import type { Locale } from '../i18n'
import type { FixedManuscript, ReadingRequest } from '../lib/product/reading'

interface Statement {
  bind(...values: string[]): Statement
  first<T>(): Promise<T | null>
  run(): Promise<unknown>
}
export interface ReadingDatabase { prepare(sql: string): Statement }
type LookupResult = { status: 'published'; manuscript: FixedManuscript }
  | { status: 'birth_time_required' | 'unavailable' }

const stems = '甲乙丙丁戊己庚辛壬癸'
const branches = '子丑寅卯辰巳午未申酉戌亥'
const dayIds = new Map(Array.from({ length: 60 }, (_, index) => [stems[index % 10] + branches[index % 12], index + 1]))
const pairKey = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)].map(value => String(value).padStart(2, '0')).join('-')

function calculatePillars(birth: BirthInput) {
  return birth.time.known
    ? calculateEightChar({ ...birth.date, ...birth.time.value }, { mode: birth.timeCorrectionMode, birthplace: birth.birthplace })
    : calculateEightCharWithoutBirthTime(birth.date)
}

const defaultNames = { ko: ['첫 번째 사람', '두 번째 사람'], en: ['the first person', 'the second person'], ja: ['一人目', '二人目'] }
const koreanParticles: Record<string, [string, string]> = {
  '은/는': ['은', '는'], '이/가': ['이', '가'], '을/를': ['을', '를'], '과/와': ['과', '와'],
  '이라면/라면': ['이라면', '라면'], '이든/든': ['이든', '든'], '이나/나': ['이나', '나'],
  '으로서는/로서는': ['으로서는', '로서는'],
}

function applyNames(text: string, names: readonly string[], locale: Locale) {
  return text.replace(/\{\{([AB])\}\}(?:\(([^()]+\/[^()]+)\))?/gu, (match, person: string, choice?: string) => {
    const name = names[person === 'A' ? 0 : 1]
    if (!choice) return name
    const particles = koreanParticles[choice]
    if (locale !== 'ko' || !particles) return name + match.slice(5)
    const last = name.charCodeAt(name.length - 1)
    const finalConsonant = last >= 0xac00 && last <= 0xd7a3 ? (last - 0xac00) % 28 : 0
    const useConsonant = finalConsonant !== 0 && !(choice === '으로서는/로서는' && finalConsonant === 8)
    return name + particles[useConsonant ? 0 : 1]
  })
}

export async function lookupPersonal(db: ReadingDatabase, birth: BirthInput, locale: Locale): Promise<LookupResult> {
  const { day } = calculatePillars(birth)
  const row = await db.prepare(`SELECT content.body FROM fixed_manuscript_release AS active
    JOIN fixed_manuscripts AS content ON content.release_id = active.release_id
    WHERE active.singleton = 1 AND content.kind = 'personal'
      AND content.locale = ? AND content.relationship = '' AND content.lookup_key = ?`).bind(locale, day).first<{ body: string }>()
  return row ? { status: 'published', manuscript: JSON.parse(row.body) as FixedManuscript } : { status: 'unavailable' }
}

export async function lookupCompatibility(db: ReadingDatabase, input: Extract<ReadingRequest, { kind: 'compatibility' }>): Promise<LookupResult> {
  const { locale, relationship } = input
  const first = calculatePillars(input.first.birth)
  const second = calculatePillars(input.second.birth)
  if ((first.timeKnown === false && first.solarTermAmbiguous) || (second.timeKnown === false && second.solarTermAmbiguous)) {
    return { status: 'birth_time_required' }
  }
  const firstDay = dayIds.get(first.day)
  const secondDay = dayIds.get(second.day)
  const firstMonth = branches.indexOf(first.month[1]) + 1
  const secondMonth = branches.indexOf(second.month[1]) + 1
  if (!firstDay || !secondDay || !firstMonth || !secondMonth) return { status: 'unavailable' }

  const dayKey = pairKey(firstDay, secondDay)
  const monthKey = pairKey(firstMonth, secondMonth)
  const rows = await db.prepare(`SELECT day.body AS day, month.body AS month
    FROM fixed_manuscript_release AS active
    JOIN fixed_manuscripts AS day ON day.release_id = active.release_id
      AND day.kind = 'compatibility-day' AND day.locale = ? AND day.relationship = ? AND day.lookup_key = ?
    JOIN fixed_manuscripts AS month ON month.release_id = active.release_id
      AND month.kind = 'compatibility-month' AND month.locale = ? AND month.relationship = ? AND month.lookup_key = ?
    WHERE active.singleton = 1`).bind(locale, relationship, dayKey, locale, relationship, monthKey)
    .first<{ day: string; month: string }>()
  if (!rows) return { status: 'unavailable' }

  const day = JSON.parse(rows.day) as FixedManuscript
  const month = JSON.parse(rows.month) as { subtitle: string; paragraphs: string[] } | null
  const names = [input.first, input.second].map((person, index) => person.name?.trim() || defaultNames[locale][index])
  if (firstDay > secondDay) names.reverse()
  const render = (text: string) => applyNames(text, names, locale)
  const chapters = month ? [...day.chapters.slice(0, 2), month, ...day.chapters.slice(2)] : day.chapters
  const manuscript = {
    greeting: render(day.greeting),
    intro: day.intro?.map(render),
    chapters: chapters.map((chapter, index) => ({
      id: String(index + 1), subtitle: render(chapter.subtitle), paragraphs: chapter.paragraphs.map(render),
    })),
  }
  return { status: 'published', manuscript }
}
