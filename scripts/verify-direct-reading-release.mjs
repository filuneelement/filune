import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, unlink, rmdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const directory = await mkdtemp('artifacts/review/filune-api-ab/.verify-release-')
const files = new Set()
const save = async (name, value) => {
  await writeFile(join(directory, name), typeof value === 'string' ? value : JSON.stringify(value))
  files.add(name)
}
const run = stage => spawnSync(process.execPath, ['scripts/direct-reading-release.mjs', stage, directory], { encoding: 'utf8' })
const clean = result => assert.equal(result.status, 0, result.stderr)
const blocked = (result, message) => {
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, message)
}
const ids = ['1', '2', '3', '4', '5', '6', '7']
const paragraphs = ids.map(id => id === '4'
  ? ['아버지와의 인연', '어머니와의 인연', '자식과의 인연', '자녀에게서 받는 덕을 시험하는 문장이야.']
  : id === '7' ? ['2020년 8월 ~ 2030년 8월', '2026년 11월 7일 ~ 2026년 12월 7일', '2026년 12월 1일', '시기의 판단을 시험하는 긴 문장이야.'] : ['해당 장의 판단을 시험하는 문장이야.'])
const draft = ['안녕, 루네야.\n\n네 이야기를 들려줄게.',
  ...ids.map((id, i) => ['## ' + id + '. 제목', '### 소제목', ...paragraphs[i]].join('\n\n')),
  '---\n\n루네가 전하는 너의 이야기였어.'].join('\n\n')
const source = { path: 'src/docs/router/01-현행판단기준.md', quote: '기존 종합 통변 7장 유지.' }
const judgment = { chapters: ids.map(id => ({
  id, conclusion: '모의 판단 ' + id, basis: '해당 장의 검증 근거', limit: '검증 범위', sources: [source],
})) }

try {
  await save('judgment.private.json', judgment)
  blocked(run('seal'), /requires separate child stars/u)
  judgment.chapters[3].childBenefit = { stars: '각 자녀성', palace: '자녀궁', effectOnStructure: '격에 대한 작용', receivedBenefit: '받는 덕', limit: '범위' }
  judgment.chapters[0].sources = [{ ...source, quote: '원자료에 없는 문구' }]
  await save('judgment.private.json', judgment)
  blocked(run('seal'), /Source excerpt missing/u)
  judgment.chapters[0].sources = [source]
  await save('judgment.private.json', judgment)
  await save('draft.md', draft)
  blocked(run('seal'), /Expected a new file/u)
  await unlink(join(directory, 'draft.md'))
  clean(run('seal'))
  files.add('judgment-seal.private.json')
  await save('draft.md', draft.replace('자녀에게서 받는 덕을 시험하는 문장이야.', '자녀에게서 받는 도움은 명식만으로 선명하게 정하기 어려워.'))
  blocked(run('inspect'), /internal limitation/u)
  await save('draft.md', draft)
  blocked(run('release'), /review.private.json/u)
  const inspected = run('inspect')
  clean(inspected)
  const { judgmentHash, draftHash, visibleCharacters, chapterCharacters } = JSON.parse(inspected.stdout)
  const review = { judgmentHash, draftHash, overall: '전체 문장과 장별 판단을 대조함', unresolved: [],
    chapters: ids.map((id, i) => ({ id, status: 'ready', checkedText: paragraphs[i].at(-1), explanation: '검증 항목' })),
  }
  review.chapters[3].status = 'needs_revision'
  await save('review.private.json', review)
  blocked(run('release'), /Unresolved chapter: 4/u)
  review.chapters[3].status = 'ready'
  await save('review.private.json', review)
  blocked(run('release'), /Missing separate review of received child benefit/u)
  review.childBenefit = {checkedText: '자녀에게서 받는 덕을 시험하는 문장이야.', basis: '자녀성과 자녀궁', explanation: '받는 덕을 대조함'}
  review.lengthReview = {visibleCharacters, chapterCharacters, shortfallReason: ''}
  await save('review.private.json', review)
  blocked(run('release'), /Short manuscript requires a reason/u)
  review.lengthReview.shortfallReason = '검증용 원고다.'
  review.lengthReview.visibleCharacters++
  await save('review.private.json', review)
  blocked(run('release'), /Length review must match/u)
  review.lengthReview.visibleCharacters--
  await save('review.private.json', review)
  await save('draft.md', draft.replace('해당 장의 판단을 시험하는 문장이야.', '수정한 판단을 시험하는 문장이야.'))
  blocked(run('release'), /Review does not match/u)
  await save('draft.md', draft)
  clean(run('release'))
  files.add('final.md')
  assert.equal(await readFile(join(directory, 'final.md'), 'utf8'), draft)
  blocked(run('release'), /EEXIST/u)
  console.log('Direct reading release checks passed')
} finally {
  for (const file of files) await unlink(join(directory, file))
  await rmdir(directory)
}
