import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const openingSentence = '지금부터 전해줄 이야기는 너를 이해하는 또 하나의 시선. 루네가 전하는 너만의 이야기야.'
const closingSentence = '루네가 전하는 너의 이야기였어.'
const chapterTitles = [
  '타고난 성격과 내면', '나의 강점과 재능', '어려움을 마주하는 방식', '인간관계와 사랑, 결혼',
  '직업운과 사회적 성취', '재물운', '인생의 흐름과 현재의 운',
]
const familySections = [
  { key: 'relationships', subject: '일반적인 인간관계와 주변 사람들과의 관계' },
  { key: 'romance', subject: '사랑과 연애에서 나타나는 성향' },
  { key: 'spouse', subject: '배우자와의 관계에서 얻는 도움의 형태와 한계' },
  { key: 'shared_life', subject: '공동생활에서 생기는 어려움과 조율할 부분' },
  { key: 'father', heading: '아버지와의 인연' },
  { key: 'mother', heading: '어머니와의 인연' },
  { key: 'children', heading: '자녀와의 인연' },
]
const luckScopes = ['greatLuck', 'yearlyLuck', 'monthlyLuck', 'dailyLuck']

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const [judgmentDirectoryArg, outputDirectoryArg, mode, ...extra] = process.argv.slice(2)
if (!judgmentDirectoryArg || !outputDirectoryArg || (mode && mode !== '--send') || extra.length) {
  throw new Error('Usage: node run-claude-writing-trial.mjs <GPT-run-directory> <output-directory> [--send]')
}
const judgmentDirectory = path.resolve(judgmentDirectoryArg)
const trialDirectory = path.resolve(outputDirectoryArg)
const labWriting = path.resolve(repositoryRoot, '../FILUNE-JUDGMENT-LAB/writing')
const model = process.env.FILUNE_CLAUDE_MODEL?.trim()
if (!model) throw new Error('Set FILUNE_CLAUDE_MODEL before preparing the request.')
const apiKey = mode === '--send' ? process.env.ANTHROPIC_API_KEY : undefined
if (mode === '--send' && !apiKey) throw new Error('Set ANTHROPIC_API_KEY before sending the request.')

const [judgmentRecord, judgmentRequest, guidance, approvedManuscript] = await Promise.all([
  readFile(path.join(judgmentDirectory, 'response.private.json'), 'utf8').then(JSON.parse),
  readFile(path.join(judgmentDirectory, 'request.private.json'), 'utf8').then(JSON.parse),
  readFile(path.join(labWriting, 'FILUNE-Interpretation-Writing-Guide.md'), 'utf8'),
  readFile(path.join(labWriting, 'approved-examples/FILUNE-Approved-Personal-Reading-KO.md'), 'utf8'),
])

const judgmentText = (judgmentRecord.output ?? [])
  .filter(item => item.type === 'message')
  .flatMap(item => item.content ?? [])
  .filter(item => item.type === 'output_text')
  .map(item => item.text)
  .join('')
if (judgmentRecord.status !== 'completed' || !judgmentText.trim()) {
  throw new Error('The saved GPT response must contain a completed judgment.')
}
const referenceMessage = judgmentRequest.input?.find(message => message.role === 'user')
if (typeof referenceMessage?.content !== 'string') throw new Error('The saved GPT request is missing its reference message.')
const { locale, verifiedCalendar, expertReferences } = JSON.parse(referenceMessage.content)
if (locale !== 'ko') throw new Error('This Claude trial uses the approved Korean manuscript and requires a Korean GPT request.')
if (!Array.isArray(expertReferences) || expertReferences.length !== 9
  || new Set(expertReferences.map(source => source.path)).size !== 9
  || expertReferences.some(source => !source.path || !Array.isArray(source.excerpts) || !source.excerpts.length
    || source.excerpts.some(excerpt => typeof excerpt.text !== 'string' || !excerpt.text.trim()))) {
  throw new Error('The saved GPT request must contain nine expert reference sources with their selected text.')
}
if (!guidance.trim() || !approvedManuscript.trim()) throw new Error('The LAB writing guide and approved manuscript must contain text.')

const periods = displayPeriods(verifiedCalendar)
const titleFields = Object.fromEntries(chapterTitles.map((title, index) => [
  'chapter_' + (index + 1), paragraphsSchema(title + '의 개인별 소제목과 본문'),
]))
titleFields.chapter_4 = requiredObject(Object.fromEntries(familySections.map(({ key, subject, heading }) => [
  key, paragraphsSchema(heading ? heading + '의 본문. 고정 소제목을 반복하지 않는다.' : subject + '의 개인별 소제목과 본문'),
])))
if (periods.length) titleFields.chapter_7 = requiredObject(Object.fromEntries(periods.map(({ key, label }) => [
  key, paragraphsSchema(label + '에 해당하는 개인별 소제목과 본문. 날짜 제목을 반복하지 않는다.'),
])))

const request = {
  model,
  max_tokens: 24000,
  system: [
    'FILUNE 고객용 한국어 개인 종합 사주풀이를 집필한다. 현재 고객의 GPT 감명으로 설명할 내용과 범위를 정하고 전문가 자료로 생활상의 의미를 확인한다.',
    '원국과 행운을 다시 감명하거나 결론을 변경하지 않는다. 집필 기준을 따르고 승인본 전체는 문체와 구성, 설명의 깊이에 참고한다.',
    '프로그램이 고정 첫·마지막 문장, 장 제목, 가족 소제목 세 개, 기간 제목을 붙인다. 각 응답 항목에 개인별 본문을 쓰고 필요한 개인별 소제목은 문단 배열의 별도 요소로 둔다. 고정 문구와 날짜 제목은 본문에서 반복하지 않는다.',
  ].join(' '),
  output_config: { format: { type: 'json_schema', schema: requiredObject({
    intro: paragraphsSchema('한국어 고정 첫 문장 다음에 이어지는 개인별 도입'),
    ...titleFields,
    closing: paragraphsSchema('한국어 고정 마지막 문장 앞에 들어갈 개인별 마무리'),
  }) } },
  messages: [{
    role: 'user',
    content: [
      { type: 'text', text: '<expert_meaning_references>\n' + JSON.stringify(expertReferences) + '\n</expert_meaning_references>' },
      { type: 'text', text: '<approved_style_reference_only>\n' + approvedManuscript + '\n</approved_style_reference_only>' },
      { type: 'text', text: '<writing_guide>\n' + guidance + '\n</writing_guide>' },
      { type: 'text', text: '<fixed_gpt_judgment_handoff>\n' + judgmentText + '\n</fixed_gpt_judgment_handoff>' },
      { type: 'text', text: [
        periods.length
          ? '7장에 사용할 검증된 기간이다. 같은 날짜 안에서 조건이 바뀌면 같은 항목 안에서 설명한다.\n'
            + periods.map(({ key, scope, label, from, to }) => [key, scope, label, from, to].filter(Boolean).join(' | ')).join('\n')
          : '제공된 표시 기간이 없다. 새 기간이나 날짜를 만들지 않는다.',
        '가족은 어떻게 가까워지고 도움을 주고받는지, 무엇을 함께 조율하는지 생활 언어로 풀어 쓴다. 앞 장에서 다룬 성향은 이 장에서 새로 알 수 있는 영향을 설명할 때 다시 사용한다. 명리 용어와 간지 표기를 고객용 본문에 남기지 않는다.',
      ].join('\n\n') },
    ],
  }],
}

await mkdir(trialDirectory, { recursive: true })
const body = JSON.stringify(request)
await writeFile(path.join(trialDirectory, 'claude-request.private.json'), body, { flag: 'wx' })
if (mode !== '--send') {
  console.log(JSON.stringify({ status: 'prepared', outputDirectory: path.relative(repositoryRoot, trialDirectory) }))
} else {
  await sendRequest()
}

function paragraphsSchema(description) {
  return { type: 'array', minItems: 1, items: { type: 'string' }, description }
}

function requiredObject(properties) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }
}

function displayPeriods(calendar) {
  if (!calendar?.timezone || !Array.isArray(calendar.scopes)) {
    throw new Error('The saved GPT request is missing verified calendar periods or their time zone.')
  }
  const format = new Intl.DateTimeFormat('en', {
    timeZone: calendar.timezone, year: 'numeric', month: 'numeric', day: 'numeric',
  })
  function koreanDate(value, includeDay) {
    const parts = Object.fromEntries(format.formatToParts(new Date(value)).map(part => [part.type, part.value]))
    return parts.year + '년 ' + parts.month + '월' + (includeDay ? ' ' + parts.day + '일' : '')
  }
  const provided = [...calendar.scopes, ...(calendar.boundaryComparison?.scopes ?? [])]
  const unique = new Map()
  for (const { scope, period } of provided) {
    if (!luckScopes.includes(scope) || !period?.from) continue
    const { from, to } = period
    const includeDay = scope === 'monthlyLuck' || scope === 'dailyLuck'
    const start = koreanDate(from, includeDay)
    const label = to && scope !== 'dailyLuck' ? start + ' ~ ' + koreanDate(to, includeDay) : start
    const identity = scope === 'dailyLuck' ? start : from + ':' + (to ?? '')
    unique.set(scope + ':' + identity, { scope, from, to, label })
  }
  return [...unique.values()]
    .sort((a, b) => luckScopes.indexOf(a.scope) - luckScopes.indexOf(b.scope) || Date.parse(a.from) - Date.parse(b.from))
    .map((period, index) => ({ ...period, key: 'period_' + (index + 1) }))
}

function assembleManuscript(draft) {
  const fixedHeadings = new Set([
    ...chapterTitles, ...familySections.flatMap(section => section.heading ? [section.heading] : []),
    ...periods.map(period => period.label),
  ])
  function bodyOf(paragraphs, section) {
    if (!Array.isArray(paragraphs) || !paragraphs.length
      || paragraphs.some(text => typeof text !== 'string' || !text.trim())) {
      throw new Error('Claude did not supply the required body for ' + section + '. The response was retained.')
    }
    const lines = paragraphs.flatMap(text => text.split(/\r?\n/u))
      .map(line => line.trim().replace(/^#{1,6}\s+/u, ''))
    if (lines.some(line => fixedHeadings.has(line) || line.includes(openingSentence) || line.includes(closingSentence))) {
      throw new Error('Claude repeated a fixed heading or greeting in ' + section + '. The response was retained.')
    }
    return paragraphs
  }
  const chapters = chapterTitles.map((subtitle, index) => {
    const id = String(index + 1)
    const contents = draft['chapter_' + id]
    if (id === '4') {
      const paragraphs = familySections.flatMap(({ key, heading }) => [
        ...(heading ? [heading] : []), ...bodyOf(contents?.[key], key),
      ])
      return { id, subtitle, paragraphs }
    }
    const paragraphs = id === '7' && periods.length
      ? periods.flatMap(({ key, label }) => [label, ...bodyOf(contents?.[key], key)])
      : bodyOf(contents, subtitle)
    return { id, subtitle, paragraphs }
  })
  chapters[6].paragraphs = [...chapters[6].paragraphs, ...bodyOf(draft.closing, 'closing'), closingSentence]
  const greeting = [openingSentence, ...bodyOf(draft.intro, 'intro')].join('\n\n')
  return { greeting, chapters }
}

async function sendRequest() {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body,
    signal: AbortSignal.timeout(600_000),
  })
  const responseText = await response.text()
  await writeFile(path.join(trialDirectory, 'claude-response.private.json'), responseText, { flag: 'wx' })
  if (!response.ok) throw new Error(`Anthropic Messages API returned HTTP ${response.status}. See the private response record.`)

  const result = JSON.parse(responseText)
  const manuscriptText = result.content?.filter(block => block.type === 'text').map(block => block.text).join('') ?? ''
  if (result.stop_reason !== 'end_turn' || !manuscriptText.trim()) {
    throw new Error('Claude did not return a completed manuscript. The private response record was retained.')
  }
  const manuscript = assembleManuscript(JSON.parse(manuscriptText))

  await writeFile(path.join(trialDirectory, 'claude-manuscript.private.json'), JSON.stringify(manuscript, null, 2), { flag: 'wx' })
  const usage = result.usage ?? {}
  await writeFile(path.join(trialDirectory, 'trial-metadata.private.json'), JSON.stringify({
    model: result.model,
    messageId: result.id,
    stopReason: result.stop_reason,
    usage: { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cacheReadInputTokens: usage.cache_read_input_tokens ?? 0 },
    manuscriptCharacters: manuscript.greeting.length + manuscript.chapters.reduce((sum, chapter) => sum + chapter.paragraphs.join('\n').length, 0),
  }, null, 2), { flag: 'wx' })
  console.log(JSON.stringify({ status: 'completed', model: result.model, usage: result.usage,
    outputDirectory: path.relative(repositoryRoot, trialDirectory) }, null, 2))
}
