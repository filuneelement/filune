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
  const child = data.chapters[3].childBenefit
  requireCondition(child && [child.stars, child.palace, child.effectOnStructure, child.receivedBenefit, child.limit].every(isText),
    'Chapter 4 requires separate child stars, palace, actual effects, received benefit and limits')
  return { raw, chapters: data.chapters }
}

const visibleCharacters = value => [...value.replace(/\r?\n/gu, '').replace(/[#*_`~]/gu, '')].length

function parseDraft(raw) {
  const text = raw.replace(/\r\n/gu, '\n').trim()
  const headings = [...text.matchAll(/^## ([1-7])\. .+$/gmu)]
  requireCondition(JSON.stringify(headings.map(match => match[1])) === JSON.stringify(chapterIds),
    'Draft must include all seven chapter headings in order')
  const sections = headings.map((match, index) => text
    .slice(match.index + match[0].length, headings[index + 1]?.index)
    .trim().split(/\n(?=---\s*(?:\n|$))/u)[0].trim())
  const greeting = text.slice(0, headings[0].index).trim()
  requireCondition((greeting.startsWith('안녕, 루네야.') || greeting.startsWith('지금부터 전해줄 이야기는 너를 이해하는 또 하나의 시선. 루네가 전하는 너만의 이야기야.')) && text.endsWith('루네가 전하는 너의 이야기였어.'),
    'Draft is missing its introduction or closing')
  const chapters = sections.map((section, index) => {
    const [subtitle, ...paragraphs] = section.split(/\n\n+/u).map(part => part.replace(/^### /u, '').trim())
    return { id: chapterIds[index], subtitle, paragraphs }
  })
  requireCondition(chapters.every(chapter => isText(chapter.subtitle) && chapter.paragraphs.length),
    'Every chapter must have a subtitle and body')
  const childSection = sections[3].split(/자식과의 인연/u)[1] ?? ''
  requireCondition(!/명식만으로[^.!?\n]*(?:어렵|어려|알 수 없|확인할 수 없)/u.test(childSection),
    'Child section contains an internal limitation instead of a received-benefit finding')
  const issues = personalManuscriptIssues({ greeting, chapters }, 'ko')
  requireCondition(!issues.length, 'Draft format failed: ' + issues.join(', '))
  return { sections, bodyCharacters: [...chapters.flatMap(({ subtitle, paragraphs }) =>
    [subtitle, ...paragraphs]).join('')].length,
    visibleCharacters: visibleCharacters(text), chapterCharacters: sections.map(visibleCharacters) }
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
  const { sections, bodyCharacters, visibleCharacters: totalCharacters, chapterCharacters } = parseDraft(draft)
  const draftHash = hash(draft)
  if (stage === 'inspect') {
    console.log(JSON.stringify({ judgmentHash: seal.judgmentHash, draftHash, bodyCharacters, visibleCharacters: totalCharacters, chapterCharacters }, null, 2))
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
      requireCondition(normalize(checkedText).length >= 12 && !['아버지와의 인연', '어머니와의 인연', '자식과의 인연'].includes(normalize(checkedText)),
        'Reviewed text must be a substantive passage from chapter ' + id)
    }
    const childReview = review.childBenefit
    requireCondition(childReview && [childReview.checkedText, childReview.basis, childReview.explanation].every(isText),
      'Missing separate review of received child benefit')
    const childSection = sections[3].split(/자식과의 인연/u)[1]
    requireCondition(childSection && normalize(childReview.checkedText).length >= 12 && normalize(childSection).includes(normalize(childReview.checkedText)),
      'Child benefit review must quote the child passage')
    requireCondition(review.lengthReview && review.lengthReview.visibleCharacters === totalCharacters &&
      JSON.stringify(review.lengthReview.chapterCharacters) === JSON.stringify(chapterCharacters),
      'Length review must match inspected total and chapter counts')
    requireCondition(totalCharacters >= 11500 || isText(review.lengthReview.shortfallReason),
      'Short manuscript requires a reason after checking omitted judgments')
    requireCondition(isText(review.overall) && Array.isArray(review.unresolved) && !review.unresolved.length,
      'Whole-manuscript review is incomplete or has unresolved issues')
    await writeFile(path('final.md'), draft, { flag: 'wx' })
    console.log(JSON.stringify({ final: relative(root, path('final.md')), bodyCharacters }))
  }
}
