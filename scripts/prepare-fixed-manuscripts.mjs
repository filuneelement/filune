import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const locales = ['ko', 'en', 'ja']
const relationships = ['lovers', 'friends', 'workplace']
const stems = '甲乙丙丁戊己庚辛壬癸'
const branches = '子丑寅卯辰巳午未申酉戌亥'
const ganZhi = Array.from({ length: 60 }, (_, index) => stems[index % 10] + branches[index % 12])
const dayHeading = /^# (.*?([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])[^\n]*)$/gmu
const pairHeading = /^#{1,4}[ \t]+(?:(?:조합|Pairing|組み合わせ)[ \t]+|\d{3,4}[ \t]+—[ \t]+)?((\d{2}-\d{2})(?=[ \t|]|$)[^\n]*)$/gmu
const chapterHeading = /^#{2,4}[ \t]+(\d+)[.．][ \t]*(.+)$/gmu

function checked(condition, label, message) {
  if (!condition) throw new Error(label + ' · ' + message)
}

export async function readManuscript(path) {
  const file = await readFile(path)
  const encoding = file[0] === 0xff && file[1] === 0xfe ? 'utf-16le'
    : file[0] === 0xfe && file[1] === 0xff ? 'utf-16be' : 'utf-8'
  return new TextDecoder(encoding, { fatal: true }).decode(file)
}

function entries(source, heading) {
  const text = source.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
  const headings = [...text.matchAll(heading)]
  return headings.map((match, index) => ({
    key: match[2], title: match[1].trim(), text: text.slice(match.index + match[0].length, headings[index + 1]?.index),
  }))
}

function pairKeys(size) {
  const ids = Array.from({ length: size }, (_, index) => String(index + 1).padStart(2, '0'))
  return ids.flatMap((first, index) => ids.slice(index).map(second => first + '-' + second))
}

function paragraphs(text) {
  return text.replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/^(?:[ \t]*---+[ \t]*|(?:>[ \t]*)?(?:관리 정보|관리정보|Admin (?:info(?:rmation)?|metadata)|管理情報)[ \t]*[:：].*|#{2,4}[ \t]+(?:고객용 원고|Customer-Facing Copy|お客様向け原稿)[ \t]*)$/gimu, '')
    .trim().split(/\n[ \t]*\n+/u).map(paragraph => paragraph.trim().replace(/^\*\*([\s\S]+)\*\*$/u, '$1')).filter(Boolean)
}

function manuscript(entry, label, firstNumber, count) {
  const start = entry.text.indexOf('<!-- CUSTOMER_START -->')
  const end = entry.text.indexOf('<!-- CUSTOMER_END -->')
  checked((start < 0 && end < 0) || (start >= 0 && end > start), label, 'unpaired customer-copy marker')
  let text = start < 0 ? entry.text : entry.text.slice(start + '<!-- CUSTOMER_START -->'.length, end)
  const title = /^\s*# ([^\n]+)/u.exec(text)
  if (title) text = text.slice(title[0].length)
  const headings = [...text.matchAll(chapterHeading)]
  checked(headings.length === count && headings.every((match, index) => Number(match[1]) === firstNumber + index),
    label, 'unexpected chapter numbering or count')
  const lead = paragraphs(text.slice(0, headings[0].index))
  const greeting = title?.[1].trim() ?? (firstNumber === 1 ? (lead.shift() ?? '') : '')
  const chapters = headings.map((match, index) => {
    const body = paragraphs(text.slice(match.index + match[0].length, headings[index + 1]?.index))
    checked(body.length > 0, label, 'empty chapter')
    checked(!body.some(line => /^(?:#{1,4}[ \t]|[>|][ \t]|(?:관리 정보|관리정보|Admin |管理情報)[ \t:：])/imu.test(line)),
      label, 'unrecognized heading or internal material in the customer copy')
    return { id: match[1], subtitle: match[2].trim(), paragraphs: body }
  })
  return { greeting, intro: lead, chapters }
}

function assertKeys(items, expected, label) {
  const actual = new Set(items.map(item => item.key))
  checked(actual.size === items.length && actual.size === expected.length && expected.every(key => actual.has(key)),
    label, 'missing, duplicate or unexpected lookup keys')
}

export function parsePersonal(source, label) {
  const items = entries(source, dayHeading)
  assertKeys(items, ganZhi, label)
  return items.map(entry => ({ key: entry.key, body: manuscript(entry, label + ' ' + entry.key, 1, 7) }))
}

export function parseDayPairs(source, relationship, label) {
  const items = entries(source, pairHeading)
  assertKeys(items, pairKeys(60), label)
  return items.map(entry => ({
    key: entry.key, body: manuscript(entry, label + ' ' + entry.key, 1, relationship === 'lovers' ? 4 : 3),
  }))
}

export function parseMonthBranches(source, label) {
  const items = entries(source, pairHeading)
  const mappings = [...source.matchAll(/^\|[ \t]*(\d{2}-\d{2})[ \t]*\|[^|\r\n]*\|[^|\r\n]*\|[ \t]*([^|\r\n]+)\|[ \t]*\r?$/gmu)]
    .map(match => ({ key: match[1], target: match[2].trim().replace(/^`|`$/gu, '') }))
  assertKeys(mappings, pairKeys(12), label)
  const inserted = mappings.filter(entry => entry.target === entry.key).map(entry => entry.key)
  const omitted = /^(?:생략|なし|省略|omit|none|skip|[-—])$/iu
  checked(inserted.length === 39 && mappings.every(entry => entry.target === entry.key || omitted.test(entry.target)), label, 'invalid month insertion map')
  assertKeys(items, inserted, label)
  const chapters = new Map(items.map(entry => [entry.key, manuscript(entry, label + ' ' + entry.key, 3, 1).chapters[0]]))
  return mappings.map(({ key }) => ({ key, body: chapters.get(key) ?? null }))
}

const sqlValue = value => "'" + value.replaceAll("'", "''") + "'"

async function loadCatalog(lab) {
  const rows = []
  const monthSignatures = new Map()
  const pathTable = await readManuscript(new URL('./FILUNE_COMPATIBILITY_FINAL_MANUSCRIPTS.md', import.meta.url))
  const pathRows = [...pathTable.matchAll(/^\|[^|]+\|[^|]+\|\s*\[[^\]]+\]\(\.\.\/FILUNE-JUDGMENT-LAB\/((ko|en|ja)\/compatibility\/(lovers|friends|workplace))\/([^/\r\n)]+)\)\s*\|\s*\[[^\]]+\]\(\.\.\/FILUNE-JUDGMENT-LAB\/\1\/([^/\r\n)]+)\)\s*\|/gmu)]
    .map(([, folder, locale, relationship, day, month]) => ({ key: locale + '/' + relationship, folder, day, month }))
  assertKeys(pathRows, locales.flatMap(locale => relationships.map(relationship => locale + '/' + relationship)), 'Final compatibility manuscript path table')
  const sources = new Map(pathRows.map(row => [row.key, row]))
  const add = (kind, locale, relationship, items) => {
    for (const { key, body } of items) rows.push([kind, locale, relationship, key, JSON.stringify(body)])
  }
  for (const locale of locales) {
    const languageFolder = resolve(lab, locale)
    const personalFolder = resolve(languageFolder, 'day-pillars')
    const personalFiles = (await readdir(personalFolder)).filter(file => /^FILUNE_60일주_01-60_.*_최종확정본\.md$/u.test(file))
    checked(personalFiles.length === 1, personalFolder, 'one approved 60-pillar manuscript is required')
    const personal = resolve(personalFolder, personalFiles[0])
    add('personal', locale, '', parsePersonal(await readManuscript(personal), personal))
    for (const relationship of relationships) {
      const source = sources.get(locale + '/' + relationship)
      const day = resolve(lab, source.folder, source.day)
      const month = resolve(lab, source.folder, source.month)
      const [daySource, monthSource] = await Promise.all([readManuscript(day), readManuscript(month)])
      add('compatibility-day', locale, relationship, parseDayPairs(daySource, relationship, day))
      const monthRows = parseMonthBranches(monthSource, month)
      const signature = monthRows.filter(row => row.body).map(row => row.key).sort().join(',')
      checked(!monthSignatures.has(relationship) || monthSignatures.get(relationship) === signature,
        month, 'insertion keys differ across languages')
      monthSignatures.set(relationship, signature)
      add('compatibility-month', locale, relationship, monthRows)
    }
  }
  return rows
}

export async function prepareFixedManuscripts(lab, output) {
  const rows = await loadCatalog(lab)
  const releaseId = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  const sql = rows.map(row => 'INSERT INTO fixed_manuscripts (release_id, kind, locale, relationship, lookup_key, body) VALUES ('
    + [releaseId, ...row].map(sqlValue).join(', ') + ') ON CONFLICT DO NOTHING;')
  sql.push('INSERT INTO fixed_manuscript_release (singleton, release_id) VALUES (1, ' + sqlValue(releaseId)
    + ') ON CONFLICT(singleton) DO UPDATE SET release_id = excluded.release_id;')
  await writeFile(output, sql.join('\n') + '\n', { flag: 'wx' })
  return { releaseId, contents: rows.length }
}

export async function runManuscriptSync([labPath, outputPath] = process.argv.slice(2)) {
  const lab = resolve(labPath ?? resolve(root, 'FILUNE-JUDGMENT-LAB'))
  const output = resolve(outputPath ?? resolve(root, 'fixed-manuscripts.private.sql'))
  const isInPublishedFolder = ['dist', 'public'].some(folder => {
    const target = relative(resolve(root, folder), output)
    return !isAbsolute(target) && !/^\.\.(?:[/\\]|$)/u.test(target)
  })
  if (isInPublishedFolder || !output.endsWith('.private.sql')) {
    throw new Error('Store the catalog as a .private.sql file outside dist and public.')
  }
  console.log(await prepareFixedManuscripts(lab, output))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runManuscriptSync()
