import type { BirthInput } from '../canonical/types'
import { calculateEightChar, calculateEightCharWithoutBirthTime } from '../calculateEightChar'

export async function prepareProductResult(birth: BirthInput) {
  const pillars = birth.time.known
    ? calculateEightChar({ ...birth.date, ...birth.time.value }, { mode: birth.timeCorrectionMode, birthplace: birth.birthplace })
    : calculateEightCharWithoutBirthTime(birth.date)
  return { pillars }
}
