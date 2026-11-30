import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'vite'

const reviewEvidence = process.argv[2] === '--specified-evidence'
const filename = process.argv[reviewEvidence ? 3 : 2]
const prepare = process.argv.includes('--prepare-only')
const count = process.argv.includes('--count-only')
if (prepare && count) throw new Error('Select one preflight mode')
if (!filename || (!prepare && !process.env.OPENAI_API_KEY?.trim())) {
  throw new Error('Provide a local input JSON path, OPENAI_API_KEY and FILUNE_READING_MODEL')
}
const model = process.env.FILUNE_READING_MODEL || (reviewEvidence ? 'gpt-6.2-sol' : undefined)
if (!model) throw new Error('Set FILUNE_READING_MODEL')
const input = JSON.parse(await readFile(filename, 'utf8'))
const vite = await createServer({ appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false } })
try {
  const [{ buildReadingEvidence }, { generateReading, prepareReadingRequests, promptVersion },
    { openAIReadingProvider, buildResponsesRequest }, { interpretationKnowledge }] = await Promise.all([
    vite.ssrLoadModule('/src/lib/reading/hybrid/evidence.ts'),
    vite.ssrLoadModule('/src/lib/reading/hybrid/generate.ts'),
    vite.ssrLoadModule('/src/server/openAIReading.ts'),
    vite.ssrLoadModule('/src/lib/reading/hybrid/interpretationKnowledge.ts'),
  ])
  if (reviewEvidence && (input.reviewOnly !== true || input.version !== 'filune-hybrid-evidence-2')) {
    throw new Error('Expected review-only evidence produced by the offline verifier')
  }
  const evidence = reviewEvidence ? { ...input, interpretationKnowledge: interpretationKnowledge(input) } : buildReadingEvidence(input)
  if (reviewEvidence && evidence.locale !== 'ko') throw new Error('Use the Korean specified-pillar review evidence')
  const first = buildResponsesRequest(model, ...prepareReadingRequests(evidence).draft())
  if (prepare || count) {
    const { model, input, instructions, text } = JSON.parse(first.body)
    const preflight = { model, requestBytes: first.bytes, inputTokens: null, generationRequests: 0 }
    if (count) {
      const response = await fetch('https://api.openai.com/v1/responses/input_tokens', {
        method: 'POST', signal: AbortSignal.timeout(60_000),
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, input, instructions, text }),
      })
      if (!response.ok) throw new Error(`OpenAI token count failed (HTTP ${response.status})`)
      const body = await response.json()
      if (!Number.isSafeInteger(body.input_tokens) || body.input_tokens < 1) throw new Error('Invalid OpenAI token count')
      preflight.inputTokens = body.input_tokens
    }
    console.log(JSON.stringify(preflight, null, 2))
  } else {
    await saveReview()
  }

  async function saveReview() {
    await mkdir('artifacts/hybrid', { recursive: true })
    const directory = await mkdtemp('artifacts/hybrid/live-')
    const json = data => JSON.stringify(data, null, 2)
    const stem = reviewEvidence ? '1985-live' : 'reading-live'
    console.log(directory)
    const calls = []
    const provider = openAIReadingProvider({ ...process.env, FILUNE_READING_MODEL: model }, (_, raw) => { calls.at(-1).raw = raw })
    const result = await generateReading(evidence, { ...provider, async request(...args) {
      const request = buildResponsesRequest(model, ...args)
      const { input, instructions, text, max_output_tokens } = JSON.parse(request.body)
      const call = { kind: args[0], requestBytes: request.bytes }
      calls.push(call)
      await writeFile(join(directory, `${stem}-evidence.json`), json({
        evidence, requests: calls.map(item => item.transport).filter(Boolean).concat(
          { input, instructions, text, max_output_tokens }),
      }))
      call.transport = { input, instructions, text, max_output_tokens }
      try {
        const response = await provider.request(...args)
        call.usage = response.usage
        call.output = response.output
        return response
      } finally {
        await writeFile(join(directory, `${stem}-review.json`), json({ status: 'pending_validation',
          attempts: calls.map(({ transport: _, ...item }) => item) }))
      }
    } })
    await writeFile(join(directory, `${stem}-review.json`), json({ promptVersion, provider: provider.name, model, ...result,
      providerCalls: calls.map(({ transport: _, ...item }) => item) }))
    const chapterSizes = result.status === 'validated' ? result.manuscript.chapters.map(chapter => ({ id: chapter.id,
      characters: chapter.paragraphs.reduce((size, paragraph) => size + [...paragraph.text.normalize('NFC')].length, 0) })) : []
    const costs = result.usage.map(usage => {
      if (model !== 'gpt-6.2-sol' || usage.cacheWriteTokens || !['default', 'standard', undefined].includes(usage.serviceTier)) return null
      const long = usage.inputTokens > 272_000
      return ((usage.inputTokens - usage.cachedInputTokens) * (long ? 4 : 2)
        + usage.cachedInputTokens * (long ? 0.2 : 0.1) + usage.outputTokens * (long ? 15 : 10)) / 1_000_000
    })
    await writeFile(join(directory, `${stem}-metrics.json`), json({ chapterSizes, requestsAttempted: calls.length,
      usage: result.usage, estimatedUsdPerResponse: costs,
      estimatedUsd: costs.length === calls.length && costs.every(cost => cost !== null) ? costs.reduce((a, b) => a + b, 0) : null }))
    if (result.status === 'validated') {
      const { greeting, chapters } = result.manuscript
      await writeFile(join(directory, `${stem}-${evidence.locale}.md`), [greeting, ...chapters.map(chapter =>
        [`## ${chapter.id}. ${chapter.subtitle}`, ...chapter.paragraphs.map(paragraph => paragraph.text)].join('\n\n'))].join('\n\n'))
    } else {
      process.exitCode = 1
    }
    console.log(result.status)
  }
} finally {
  await vite.close()
}
