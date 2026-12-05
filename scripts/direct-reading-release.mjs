import { createHash } from 'node:crypto'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { personalManuscriptIssues } from '../src/server/personalReadingChecks.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sourceRoot = resolve(root, 'src/docs/router')
const runsRoot = resolve(root, 'artifacts/review/filune-api-ab')
const chapterIds = ['1', '2', '3', '4', '5', '6', '7']
const normalize = value => value.replace(/\s+/gu, ' ').trim()
const hash = value => createHash('sha256').update(value).digest('hex')
const isText = value => typeof value === 'string' && value.trim().length > 0
const inside = (parent, path) => path.startsWith(parent + sep)
const requireCondition = (condition, message) => {
  if (!condition) throw new Error(message)
}

async function requireAbsent(path) {
  try { await realpath(path) }
  catch (error) { if (error.code === 'ENOENT') return; throw error }
  throw new Error('Expected a new file: ' + path)
}

async function readJudgment(path) {
  const raw = await readFile(path, 'utf8')
  const data = JSON.parse(raw)
  requireCondition(JSON.stringify(data.chapters?.map(({ id }) => id)) === JSON.stringify(chapterIds),
    'Judgment must cover chapters 1 through 7 in order')
  const conclusions = new Set()
  for (const { id, conclusion, basis, limit, sources } of data.chapters) {
    requireCondition([conclusion, basis, limit].every(isText) && Array.isArray(sources) && sources.length,
      'Missing conclusion, chart basis, scope or source for chapter ' + id)
    const key = normalize(conclusion)
    requireCondition(!conclusions.has(key), 'Duplicate chapter conclusion: ' + id)
    conclusions.add(key)
    for (const { path: source, quote } of sources) {
      requireCondition(isText(source) && !isAbsolute(source) && isText(quote),
        'Expected a local source and exact excerpt for chapter ' + id)
      const sourcePath = await realpath(resolve(root, source))
      requireCondition(inside(sourceRoot, sourcePath), 'Source outside the FILUNE router documents: ' + source)
      requireCondition(normalize(await readFile(sourcePath, 'utf8')).includes(normalize(quote)),
        'Source excerpt missing for chapter ' + id + ': ' + source)
    }
  }
  return { raw, chapters: data.chapters }
}

function parseDraft(raw) {
  const text = raw.replace(/\r\n/gu, '\n').trim()
  const headings = [...text.matchAll(/^## ([1-7])\. .+$/gmu)]
  requireCondition(JSON.stringify(headings.map(match => match[1])) === JSON.stringify(chapterIds),
    'Draft must include all seven chapter headings in order')
  const sections = headings.map((match, index) => text
    .slice(match.index + match[0].length, headings[index + 1]?.index)
    .trim().split(/\n(?=---\s*(?:\n|$))/u)[0].trim())
  const greeting = text.slice(0, headings[0].index).trim()
  requireCondition(greeting.startsWith('안녕, 루네야.') && text.endsWith('루네가 전하는 너의 이야기였어.'),
    'Draft is missing its introduction or closing')
  const chapters = sections.map((section, index) => {
    const [subtitle, ...paragraphs] = section.split(/\n\n+/u).map(part => part.replace(/^### /u, '').trim())
    return { id: chapterIds[index], subtitle, paragraphs }
  })
  requireCondition(chapters.every(chapter => isText(chapter.subtitle) && chapter.paragraphs.length),
    'Every chapter must have a subtitle and body')
  const issues = personalManuscriptIssues({ greeting, chapters }, 'ko')
  requireCondition(!issues.length, 'Draft format failed: ' + issues.join(', '))
  return { sections, bodyCharacters: [...chapters.flatMap(({ subtitle, paragraphs }) =>
    [subtitle, ...paragraphs]).join('')].length }
}

const [stage, directory] = process.argv.slice(2)
requireCondition(['seal', 'inspect', 'release'].includes(stage) && directory,
  'Usage: node scripts/direct-reading-release.mjs <seal|inspect|release> <run directory>')
const run = await realpath(resolve(directory))
requireCondition(inside(runsRoot, run), 'Run directory must be inside ' + relative(root, runsRoot))
const path = filename => resolve(run, filename)
const judgment = await readJudgment(path('judgment.private.json'))
if (stage === 'seal') {
  await requireAbsent(path('draft.md'))
  await requireAbsent(path('final.md'))
  await writeFile(path('judgment-seal.private.json'), JSON.stringify({ judgmentHash: hash(judgment.raw) }) + '\n', { flag: 'wx' })
  console.log('Judgment sealed. Write draft.md next.')
} else {
  const seal = JSON.parse(await readFile(path('judgment-seal.private.json'), 'utf8'))
  requireCondition(seal.judgmentHash === hash(judgment.raw), 'Judgment changed after it was sealed')
  const draft = await readFile(path('draft.md'), 'utf8')
  const { sections, bodyCharacters } = parseDraft(draft)
  const draftHash = hash(draft)
  if (stage === 'inspect') {
    console.log(JSON.stringify({ judgmentHash: seal.judgmentHash, draftHash, bodyCharacters }, null, 2))
  } else {
    const review = JSON.parse(await readFile(path('review.private.json'), 'utf8'))
    requireCondition(review.judgmentHash === seal.judgmentHash && review.draftHash === draftHash,
      'Review does not match the current judgment and draft')
    requireCondition(JSON.stringify(review.chapters?.map(({ id }) => id)) === JSON.stringify(chapterIds),
      'Review must cover chapters 1 through 7 in order')
    for (const [index, { id, status, checkedText, explanation }] of review.chapters.entries()) {
      requireCondition(status === 'ready' && isText(explanation), 'Unresolved chapter: ' + id)
      requireCondition(isText(checkedText) && normalize(sections[index]).includes(normalize(checkedText)),
        'Reviewed text missing from chapter ' + id)
    }
    requireCondition(isText(review.overall) && Array.isArray(review.unresolved) && !review.unresolved.length,
      'Whole-manuscript review is incomplete or has unresolved issues')
    await writeFile(path('final.md'), draft, { flag: 'wx' })
    console.log(JSON.stringify({ final: relative(root, path('final.md')), bodyCharacters }))
  }
}
