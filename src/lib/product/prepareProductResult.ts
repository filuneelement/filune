import type { BirthInput } from '../canonical/types'
import type { Locale } from '../../i18n'
import { calculateEightChar, calculateEightCharWithoutBirthTime } from '../calculateEightChar'
import { readFreeResult } from './readFreeResult'

export async function prepareProductResult(birth: BirthInput, locale: Locale) {
  const pillars = birth.time.known
    ? calculateEightChar({ ...birth.date, ...birth.time.value }, { mode: birth.timeCorrectionMode, birthplace: birth.birthplace })
    : calculateEightCharWithoutBirthTime(birth.date)
  const reading = await readFreeResult({ kind: 'personal', birth, locale })
  return { pillars, reading }
}
