import { readFile, writeFile, mkdir, appendFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

// The current Codex session is the analyst. The driver never starts another model or fetches a URL.
const router = fileURLToPath(new URL('../src/docs/router/', import.meta.url))
const files = { facts: 'facts.private.json', input: 'input.private.json' }
const stages = [
  { id: '01-natal', route: 'R01–R06', sources: ['S01', 'S02', 'S05'],
    headings: ['기초 확인', '실제 격과 용신', '본기 가정과 성패', '작용과 구응', '왕쇠와 감당력', '천간 희기', '지지 희기'] },
  { id: '02-life', route: 'R07–R12', sources: ['S03', 'S08', 'S09'],
    headings: ['일주 원문 대조', '성격과 내면', '재능과 학문', '어려움과 극복', '부친덕', '모친덕', '배우자덕과 인연', '자녀덕', '동료와 형제', '직업과 사회적 성취', '재물'] },
  { id: '03-luck', route: 'R13', sources: ['S04', 'S07'], headings: ['범위와 승계'] },
  { id: '04-outline', route: 'R14 집필 준비', sources: [], headings: [
    '이 사람을 관통하는 흐름', '운에서 달라지는 지점', '1장 생활 결론', '2장 생활 결론',
    '3장 생활 결론', '4장 생활 결론', '5장 생활 결론', '6장 생활 결론', '7장 생활 결론', '장별 원자료 근거',
  ] },
  { id: '04-reading', route: 'R14·R17', sources: [], headings: [
    '1. 타고난 성격과 내면', '2. 나의 강점과 재능', '3. 어려움과 극복', '4. 인간관계와 사랑, 결혼',
    '5. 직업운과 사회적 성취', '6. 재물운', '7. 인생의 흐름과 현재의 운',
  ] },
]
const luckFields = ['격 변화와 성패', '천간 희기', '지지 희기', '목적·수단·변화', '도움·방해·결과', '성향·육친 연결']
const dayPillarFields = ['원문 특징', '전체 명식에서 강화·제한하는 근거', '고객에게 전달할 판단']
const chapterEvidenceFields = Array.from({ length: 7 }, (_, i) => `${i + 1}장`)
const readJson = async file => JSON.parse(await readFile(file, 'utf8'))
const stageFile = (dir, stage) => join(dir, stage.id + '.md')
const sourceLog = (dir, stage) => join(dir, stage.id + '.sources.jsonl')
const missingFile = error => error.code === 'ENOENT'
async function optionalText(file) {
  try { return await readFile(file, 'utf8') } catch (error) {
    if (missingFile(error)) return ''
    throw error
  }
}

function periods(facts) {
  const all = [...facts.current, ...facts.adjacent, ...facts.next].flatMap(scope => scope?.period ? [scope.period] : [])
  return [...new Map(all.map(period => [period.id, period])).values()]
}
function sections(text) {
  const headings = [...text.matchAll(/^## (.+)$/gmu)]
  return new Map(headings.map((heading, i) => [
    heading[1].trim(), text.slice(heading.index + heading[0].length, headings[i + 1]?.index).trim(),
  ]))
}
const substantive = value => Boolean(value?.trim() && !/^(?:(?:TODO|TBD|미작성|검토 중)[.!]?|[…._-]+)$/iu.test(value.trim()))
const labeledJudgments = block => new Map([...block.matchAll(/^- ([^:\n]+): (.+)$/gmu)].map(match => [match[1], match[2]]))

async function indexedSource(id) {
  const index = await readFile(join(router, '02-원자료참조표.md'), 'utf8')
  const row = [...index.matchAll(/^\| (S0[1-9]) \| (sources\/[^|]+\.md) \|/gmu)].find(match => match[1] === id)
  if (!row) throw new Error('Source must be an indexed Markdown file')
  return { path: row[2], lines: (await readFile(join(router, row[2]), 'utf8')).split(/\r?\n/u) }
}

async function dayPillarSource(facts) {
  const pillar = facts.calendar.day.value.ganZhi
  const { path, lines } = await indexedSource('S09')
  const headings = lines.flatMap((line, i) => /^\s*\d+\.\s+.*일주/u.test(line) ? [{ line, i }] : [])
  const index = headings.findIndex(heading => heading.line.includes(pillar))
  if (index < 0) throw new Error('S09 section not found for ' + pillar)
  return { source: 'S09', path, pillar, from: headings[index].i + 1, to: headings[index + 1]?.i ?? lines.length }
}

function readEntireSection(receipts, section) {
  let nextLine = section.from
  const ranges = receipts.filter(receipt => receipt.source === section.source && receipt.path === section.path)
    .sort((left, right) => left.from - right.from)
  for (const { from, to } of ranges) {
    if (from > nextLine) break
    nextLine = Math.max(nextLine, to + 1)
    if (nextLine > section.to) return true
  }
  return false
}

async function inspectStage(dir, stage, facts) {
  const text = await optionalText(stageFile(dir, stage))
  const blocks = sections(text)
  const missing = stage.headings.filter(heading => !substantive(blocks.get(heading)))
  if (stage.id === '03-luck') {
    for (const { id } of periods(facts)) {
      const block = blocks.get(id) ?? ''
      const judgments = labeledJudgments(block)
      for (const key of luckFields) if (!substantive(judgments.get(key))) missing.push(id + ' / ' + key)
    }
  }
  const read = (await optionalText(sourceLog(dir, stage))).split('\n').filter(Boolean).map(line => JSON.parse(line))
  for (const source of stage.sources) {
    if (source !== 'S09' && !read.some(receipt => receipt.source === source)) missing.push(source + ' 원문 읽기')
  }
  if (stage.id === '02-life') {
    const section = await dayPillarSource(facts)
    if (!readEntireSection(read, section)) missing.push(`S09 ${section.pillar} 전체 절 읽기 (L${section.from}–${section.to})`)
    const judgments = labeledJudgments(blocks.get('일주 원문 대조') ?? '')
    for (const field of dayPillarFields) if (!substantive(judgments.get(field))) missing.push('일주 원문 대조 / ' + field)
  }
  if (stage.id === '04-outline') {
    const evidence = labeledJudgments(blocks.get('장별 원자료 근거') ?? '')
    for (const field of chapterEvidenceFields) if (!substantive(evidence.get(field))) missing.push('장별 원자료 근거 / ' + field)
  }
  if (stage.id === '04-reading') {
    const order = [...text.matchAll(/^## (.+)$/gmu)].map(match => match[1].trim())
    if (order.join('\n') !== stage.headings.join('\n')) missing.push('7장 제목·순서')
    const review = sections(await optionalText(join(dir, '04-review.md')))
    for (const heading of ['누락 및 보완', '최종 대조', '개인화와 반복 점검', '원자료와 고객 판단 대조']) if (!substantive(review.get(heading))) {
      missing.push('04-review.md / ' + heading)
    }
  }
  return missing
}

// Input accepts a canonical BirthInput, or a Korean city with date/time and gender.
async function start(inputFile, dir) {
  const supplied = await readJson(inputFile)
  const vite = await createServer({ appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false } })
  try {
    const { buildRouterChart } = await vite.ssrLoadModule('/src/lib/routerFacts/chart.ts')
    let birth = supplied.birth
    if (!birth) {
      const { searchKoreaLocations } = await vite.ssrLoadModule('/src/lib/koreaLocationSearch.ts')
      const match = typeof supplied.city === 'string' && searchKoreaLocations(supplied.city, 1)[0]
      if (!match || ![match.displayName, match.region, match.city].some(name => name === supplied.city
        || name.replace(/(?:특별|광역|특별자치)시$/u, '') === supplied.city)) {
        throw new Error('Use an exact Korean city name or canonical BirthInput')
      }
      birth = { date: supplied.date, time: supplied.time, gender: supplied.gender, timeCorrectionMode: 'longitude', birthplace: match }
    }
    const input = { birth, locale: supplied.locale, referenceTime: supplied.referenceTime ?? new Date().toISOString() }
    if (input.locale !== 'ko') throw new Error('The local staged personal workflow currently supports Korean')
    const facts = buildRouterChart(birth, input.referenceTime)
    await mkdir(dir)
    for (const [file, value] of [[files.facts, facts], [files.input, input]]) {
      await writeFile(join(dir, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
    }
  } finally { await vite.close() }
}

async function next(dir) {
  const facts = await readJson(join(dir, files.facts))
  for (const [index, stage] of stages.entries()) {
    const missing = await inspectStage(dir, stage, facts)
    if (missing.length) return {
      stage: stage.id, route: stage.route, missing,
      output: stageFile(dir, stage), previous: stages.slice(0, index).map(item => stageFile(dir, item)),
      ...(index <= 2 ? { facts: join(dir, files.facts) } : {}),
      ...(stage.id === '02-life' ? {
        dayPillarSource: await dayPillarSource(facts),
        dayPillarFields: dayPillarFields.map(field => '- ' + field + ': …'),
      } : {}),
      ...(index === 2 ? { periods: periods(facts), fields: luckFields.map(field => '- ' + field + ': …') } : {}),
      ...(stage.id === '04-outline' ? {
        chapterEvidenceFields: chapterEvidenceFields.map(field => '- ' + field + ': …'),
        writingFocus: '장별 생활 결론과 그 결론을 뒷받침하는 원자료 위치, 내부 분석의 실제 작용, 해석의 한계를 기록한 뒤 집필한다.',
      } : {}),
      ...(stage.id === '04-reading' ? {
        review: join(dir, '04-review.md'),
        writingFocus: '각 장과 소주제의 첫 문장을 구체적 생활 결론으로 쓴다. 같은 명식 근거도 장마다 다른 생활 의미로 설명한다. R17에서 다른 사람에게 그대로 옮겨도 될 문장과 장 사이의 반복을 수정하고 근거가 부족하면 앞 분석 단계의 판단을 점검한다.',
      } : {}),
      authority: ['00-통합명리라우터.md', '01-현행판단기준.md', '02-원자료참조표.md'].map(file => join(router, file)),
    }
  }
  return { stage: 'complete', manuscript: stageFile(dir, stages.at(-1)) }
}

async function source(dir, stageId, id, startLine, endLine) {
  const stage = stages.find(item => item.id === stageId)
  if (!stage) throw new Error('Unknown stage')
  const { path, lines } = await indexedSource(id)
  if (!(Number.isInteger(startLine) && Number.isInteger(endLine) && startLine >= 1
    && endLine >= startLine && endLine <= lines.length)) throw new Error('Invalid source range')
  const from = Math.max(1, startLine - 4), to = Math.min(lines.length, endLine + 4)
  const receipt = { source: id, path, from, to }
  console.log(lines.slice(from - 1, to).map((line, i) => `${from + i} ${line}`).join('\n'))
  await appendFile(sourceLog(dir, stage), JSON.stringify(receipt) + '\n')
}

async function manuscript(dir) {
  const state = await next(dir)
  if (state.stage !== 'complete') throw new Error('Complete or repair ' + state.stage + ' before exporting')
  const text = (await readFile(state.manuscript, 'utf8')).trim()
  const greeting = text.split(/^## /mu)[0].split(/\r?\n/u)
    .filter(line => !line.startsWith('# ')).join('\n').trim()
  const blocks = sections(text)
  const chapters = stages.at(-1).headings.map(heading => {
    const [id, subtitle] = heading.split('. ')
    const paragraphs = blocks.get(heading).split(/\r?\n\s*\r?\n/u)
      .map(paragraph => paragraph.replace(/^### /u, '').replaceAll('**', '').trim())
    return { id, subtitle, paragraphs }
  })
  const output = join(dir, 'manuscript.private.json')
  await writeFile(output, JSON.stringify({ greeting, chapters }, null, 2) + '\n')
  console.log(output)
}

const [command, first, second, third, fourth, fifth] = process.argv.slice(2)
if (command === 'start' && first && second) {
  const dir = resolve(second)
  await start(resolve(first), dir)
  console.log(JSON.stringify(await next(dir), null, 2))
} else if (command === 'next' && first) {
  console.log(JSON.stringify(await next(resolve(first)), null, 2))
} else if (command === 'source' && first) {
  await source(resolve(first), second, third, Number(fourth), Number(fifth))
} else if (command === 'manuscript' && first) {
  await manuscript(resolve(first))
} else {
  throw new Error('Usage: start INPUT NEW_DIRECTORY | next DIRECTORY | source DIRECTORY STAGE S01 FROM TO | manuscript DIRECTORY')
}
