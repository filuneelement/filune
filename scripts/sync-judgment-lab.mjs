import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const lab = resolve(root, process.argv[2] ?? 'FILUNE-JUDGMENT-LAB')
const bundled = resolve(root, 'src/docs/judgment-lab')
// The existing one-call Worker keeps its bundled guide. The Claude runner reads its guide from LAB.
const files = [
  'rules/FILUNE-Common-Rules-Integrated-v4.1.md',
  ...[
    '01-Insu', '02-Siksin', '03-Sanggwan', '04-Jeonggwan', '05-Jaegyeok',
    '06-Chilsal', '07-Yangin', '08-Bigeon-Geopjae',
  ].map(name => 'rules/FILUNE-Gyeok-' + name + '.md'),
  'compatibility/rules/FILUNE_삼주_궁합_판단_규칙.md',
  'compatibility/writing/FILUNE_궁합_집필_공통_기준.md',
  ...['연인_부부', '친구', '직장_동료', '직장_상하관계'].map(type =>
    'compatibility/writing/FILUNE_' + type + '_궁합_집필_기준.md'),
  'compatibility/references/FILUNE_연인_궁합_집필_참고_원고.md',
  ...Object.entries({ ko: '한국어', en: '영어', ja: '일본어', 'zh-TW': '번체중문' }).map(([locale, language]) =>
    'day-pillars/' + locale + '/FILUNE_60일주_01-60_' + language + '_최종확정본.md'),
]

async function convertReferences() {
  const python = process.env.FILUNE_REFERENCE_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3')
  try {
    const { stdout } = await promisify(execFile)(python, [
      resolve(root, 'scripts/export-reading-references.py'), resolve(lab, 'references'),
      resolve(root, 'scripts/fixtures/reading-example-anchors.json'),
    ], { maxBuffer: 8 * 1024 * 1024, windowsHide: true })
    return JSON.parse(stdout)
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'EACCES') throw error
    throw new Error('Set FILUNE_REFERENCE_PYTHON to a local Python 3 executable.', { cause: error })
  }
}

// Validate and convert all inputs before writing deployable copies.
const [documents, converted] = await Promise.all([
  Promise.all(files.map(file => readFile(resolve(lab, file)))), convertReferences(),
])
const primary = resolve(root, 'src/docs/router/sources/primary')
const outputs = [
  ...files.map((file, index) => [resolve(bundled, file), documents[index]]),
  [resolve(primary, '06-합충형파해.md'), Buffer.from(converted.relations)],
  [resolve(primary, '07-사주풀이예시.md'), Buffer.from(converted.examples)],
  [resolve(primary, '07-사주풀이예시.excerpts.json'), Buffer.from(JSON.stringify(converted.excerpts, null, 2) + '\n')],
]
let updated = 0
for (const [destination, content] of outputs) {
  const existing = await readFile(destination).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (existing?.equals(content)) continue
  await mkdir(dirname(destination), { recursive: true })
  await writeFile(destination, content)
  updated++
}
console.log('Synced ' + files.length + ' Markdown originals and 2 DOCX references from ' + lab
  + ' (' + updated + ' files updated, including the generated excerpt index when changed)')
