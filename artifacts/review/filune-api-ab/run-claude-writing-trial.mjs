// 이전 Claude 집필 시험. 모델과 입력 구성이 현재 GPT → Claude 시험과 다르다.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const trialDirectory = path.join(repositoryRoot, 'artifacts/review/filune-api-ab/claude-writing-sinyu-1985')
const judgmentPath = path.join(repositoryRoot, 'artifacts/review/filune-api-ab/editorial-sinyu-1985/B-judgment-response.private.json')
const approvedManuscriptPath = path.join(repositoryRoot, 'artifacts/review/2026-12-01-서울-1985-남성-승인문장-일치본.md')
const guidancePath = path.join(repositoryRoot, 'artifacts/review/filune-api-ab/approved-guidance.md')
const calculationPath = path.join(repositoryRoot, 'artifacts/review/filune-api-ab/editorial-sinyu-1985/calculation.private.json')

const apiKey = process.env.ANTHROPIC_API_KEY
const model = process.env.FILUNE_CLAUDE_MODEL ?? 'claude-sonnet-4-6'
if (!apiKey) throw new Error('Set ANTHROPIC_API_KEY in the environment before running this trial.')

const [judgmentRecord, approvedManuscript, guidance, calculation] = await Promise.all([
  readFile(judgmentPath, 'utf8').then(JSON.parse),
  readFile(approvedManuscriptPath, 'utf8'),
  readFile(guidancePath, 'utf8'),
  readFile(calculationPath, 'utf8').then(JSON.parse),
])

const responseData = judgmentRecord.data
const judgmentMessage = responseData?.output?.find(item => item.type === 'message')
const judgmentText = judgmentMessage?.content?.find(item => item.type === 'output_text')?.text
if (!judgmentText) throw new Error('The saved GPT judgment has no completed text output.')
const judgment = JSON.parse(judgmentText)
if (judgment.chapters?.length !== 7) throw new Error('The GPT handoff must contain all seven chapter judgments.')

const request = {
  model,
  max_tokens: 24000,
  system: `너는 FILUNE 고객용 통변 원고의 집필자다. 제공된 확정 명리 판단을 고객이 읽기 쉬운 한국어 원고로 옮긴다. 명리 판단을 새로 만들거나 변경하지 않는다. 근거 자료와 확정 판단이 다르게 보이면 확정 판단의 범위와 한계를 유지한다. 근거가 제시되지 않은 심리, 행동, 가족의 지원·사건, 직업 이력은 만들지 않는다. 승인본은 문체·문장 호흡·문단 여백·장 사이의 흐름만 참고하고, 그 사람의 성향·관계·사건·시기·해석은 가져오지 않는다. 승인 지침의 7장 구성, 각 장의 구별된 역할, 고객용 자연스러운 반말, 한 문장 한 줄과 문단 여백을 따른다. 고정 도입 문구는 “지금부터 전해줄 이야기는 너를 이해하는 또 하나의 시선. 루네가 전하는 너만의 이야기야.”로 시작한다. 원고는 약 11,500자 분량을 목표로 하되 반복으로 분량을 채우지 않는다. 명리 용어와 오행 기운 비유는 고객 원고에 쓰지 않는다. 결과는 greeting과 chapters 배열을 갖춘 JSON만 출력한다. 각 chapter에는 id, subtitle, paragraphs를 둔다. 운의 기간은 입력된 판단을 따른다.`,
  messages: [{
    role: 'user',
    content: [
      { type: 'text', text: '<approved_guidance>\n' + guidance + '\n</approved_guidance>' },
      { type: 'text', text: '<confirmed_chart_and_calculation>\n' + JSON.stringify(calculation) + '\n</confirmed_chart_and_calculation>' },
      { type: 'text', text: '<fixed_gpt_judgment_handoff>\n' + JSON.stringify(judgment) + '\n</fixed_gpt_judgment_handoff>' },
      { type: 'text', text: '<approved_style_reference_only>\n' + approvedManuscript + '\n</approved_style_reference_only>' },
    ],
  }],
}

await mkdir(trialDirectory, { recursive: true })
await writeFile(path.join(trialDirectory, 'claude-request.private.json'), JSON.stringify({ ...request, system: '[private prompt saved in source script]' }, null, 2), { flag: 'wx' })
const response = await fetch('https://api.anthropic.com/v1/messages', {
  method: 'POST',
  headers: {
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
    'content-type': 'application/json',
  },
  body: JSON.stringify(request),
  signal: AbortSignal.timeout(300_000),
})
const responseText = await response.text()
await writeFile(path.join(trialDirectory, 'claude-response.private.json'), responseText, { flag: 'wx' })
if (!response.ok) throw new Error(`Anthropic Messages API returned HTTP ${response.status}. See the private response record.`)

const result = JSON.parse(responseText)
const manuscriptText = result.content?.filter(block => block.type === 'text').map(block => block.text).join('\n') ?? ''
const start = manuscriptText.indexOf('{')
const end = manuscriptText.lastIndexOf('}')
if (start < 0 || end <= start) throw new Error('Claude returned no JSON manuscript. The private response record was retained.')
const manuscript = JSON.parse(manuscriptText.slice(start, end + 1))
if (typeof manuscript.greeting !== 'string' || manuscript.chapters?.length !== 7) {
  throw new Error('Claude output did not contain a greeting and seven chapters. The private response record was retained.')
}

await writeFile(path.join(trialDirectory, 'claude-manuscript.private.json'), JSON.stringify(manuscript, null, 2), { flag: 'wx' })
const usage = result.usage ?? {}
await writeFile(path.join(trialDirectory, 'trial-metadata.private.json'), JSON.stringify({
  model: result.model,
  messageId: result.id,
  stopReason: result.stop_reason,
  usage: { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cacheReadInputTokens: usage.cache_read_input_tokens ?? 0 },
  manuscriptCharacters: manuscript.greeting.length + manuscript.chapters.reduce((sum, chapter) => sum + chapter.paragraphs.join('\n').length, 0),
}, null, 2), { flag: 'wx' })
console.log(JSON.stringify({ status: 'completed', model: result.model, usage: result.usage, outputDirectory: path.relative(repositoryRoot, trialDirectory) }, null, 2))
