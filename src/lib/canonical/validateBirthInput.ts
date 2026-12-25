import type { BirthInput } from './types'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isBirthInput(value: unknown): value is BirthInput {
  if (!isRecord(value) || !isRecord(value.date) || !isRecord(value.time)) return false
  const { year, month, day } = value.date
  if (typeof year !== 'number' || typeof month !== 'number' || typeof day !== 'number'
    || ![year, month, day].every(Number.isInteger)) return false
  const calendar = new Date(0)
  calendar.setUTCHours(0, 0, 0, 0)
  calendar.setUTCFullYear(year, month - 1, day)
  if (year < 1 || year > 9999 || calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1
    || calendar.getUTCDate() !== day) return false
  const timeValid = value.time.known === false || (value.time.known === true && isRecord(value.time.value)
    && Number.isInteger(value.time.value.hour) && Number(value.time.value.hour) >= 0 && Number(value.time.value.hour) <= 23
    && Number.isInteger(value.time.value.minute) && Number(value.time.value.minute) >= 0 && Number(value.time.value.minute) <= 59)
  if (!timeValid || !['none', 'longitude', 'trueSolarTime'].includes(String(value.timeCorrectionMode))) return false
  if (value.gender !== undefined && value.gender !== '女性' && value.gender !== '男性') return false
  if (value.birthplace === undefined) return true
  return isRecord(value.birthplace) && typeof value.birthplace.code === 'string'
    && typeof value.birthplace.countryCode === 'string' && typeof value.birthplace.region === 'string'
    && typeof value.birthplace.city === 'string' && typeof value.birthplace.displayName === 'string'
    && typeof value.birthplace.timezone === 'string'
    && typeof value.birthplace.latitude === 'number' && Number.isFinite(value.birthplace.latitude)
    && typeof value.birthplace.longitude === 'number' && Number.isFinite(value.birthplace.longitude)
}
