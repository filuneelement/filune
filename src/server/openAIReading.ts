import type { Provider } from '../lib/reading/hybrid/generate'

export interface ReadingProviderEnv {
  OPENAI_API_KEY?: string
  FILUNE_READING_PROVIDER?: string
  FILUNE_READING_MODEL?: string
  FILUNE_READING_INPUT_USD_PER_MILLION?: string
  FILUNE_READING_CACHED_INPUT_USD_PER_MILLION?: string
  FILUNE_READING_OUTPUT_USD_PER_MILLION?: string
  FILUNE_READING_MAX_REQUEST_BYTES?: string
}

type ResponseBody = {
  id: string
  model: string
  status: string
  service_tier?: string
  output: { type: string; content?: { type: string; text?: string }[] }[]
  usage: { input_tokens: number; input_tokens_details?: { cached_tokens: number; cache_write_tokens?: number };
    output_tokens: number; output_tokens_details?: { reasoning_tokens: number } }
}

/** Use short transport keys for opaque references. Stored evidence keeps its original IDs. */
export function packReadingPayload(input: string) {
  const parsed: unknown = JSON.parse(input)
  const ids = new Map<string, string>()
  const originals = new Map<string, string>()
  const encoder = new TextEncoder()
  // A manuscript can contain text resembling a transport ID. Keep the
  // transport namespace distinct from every literal in the same payload.
  let prefix = '@ref'
  while (input.includes(`"${prefix}`)) prefix += '_'
  let repeatedReferences = 0
  let repeatedReferenceBytes = 0
  const packed = JSON.stringify(parsed, (_, value: unknown) => {
    if (typeof value !== 'string' || value.length < 48 || !/^[a-z][a-z0-9_-]*:/iu.test(value) || /\s/u.test(value)) return value
    const prior = ids.get(value)
    if (prior) {
      repeatedReferences++
      repeatedReferenceBytes += encoder.encode(JSON.stringify(value)).length
      return prior
    }
    const id = `${prefix}${(ids.size + 1).toString(36)}`
    ids.set(value, id)
    originals.set(id, value)
    return id
  })
  return { packed, referenceCount: ids.size, repeatedReferences, repeatedReferenceBytes, expand: () => JSON.parse(packed, (_, value: unknown) =>
    typeof value === 'string' ? originals.get(value) ?? value : value) as unknown,
    restore: (output: string) => JSON.parse(output, (key, value: unknown) =>
    ['evidenceIds', 'periodScopeIds', 'palaceAndKinshipIds'].includes(key) && Array.isArray(value)
      ? value.map(id => originals.get(id) ?? id) : value) as unknown }
}

export function buildResponsesRequest(model: string, kind: 'manuscript' | 'review', instructions: string, input: string, schema: unknown) {
  const transport = packReadingPayload(input)
  const body = JSON.stringify({
    model, instructions, input: transport.packed, store: false, max_output_tokens: kind === 'manuscript' ? 24000 : 6000,
    text: { format: { type: 'json_schema', name: `filune_${kind}`, strict: true, schema } },
  })
  return { ...transport, body, bytes: new TextEncoder().encode(body).length }
}

export function openAIReadingProvider(env: ReadingProviderEnv, onResponseText?: (kind: 'manuscript' | 'review', text: string) => void): Provider {
  const { OPENAI_API_KEY: key, FILUNE_READING_MODEL: model, FILUNE_READING_PROVIDER: provider = 'openai' } = env
  if (provider !== 'openai' || !key || !model) throw new Error('Reading provider unavailable')
  const maxBytes = Number(env.FILUNE_READING_MAX_REQUEST_BYTES ?? 2_000_000)
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error('Invalid request size limit')
  return {
    name: provider, model, requiresPublicationQuality: true,
    async request(kind, instructions, input, schema) {
      const { body: requestBody, bytes, restore } = buildResponsesRequest(model, kind, instructions, input, schema)
      if (bytes > maxBytes) throw new Error('Reading request exceeds configured byte limit')
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(150_000),
        body: requestBody,
      })
      if (!response.ok) throw new Error('Reading provider rejected request')
      const body = await response.json() as ResponseBody
      const content = body.output.flatMap(item => item.type === 'message' ? item.content ?? [] : [])
      const text = content.filter(item => item.type === 'output_text').map(item => item.text ?? '').join('')
      onResponseText?.(kind, text)
      let output: unknown = null
      if (body.status === 'completed' && !content.some(item => item.type === 'refusal')) {
        try { output = restore(text) } catch { /* Keep billed usage for malformed output. */ }
      }
      return { output, usage: { model: body.model, responseId: body.id, inputTokens: body.usage.input_tokens,
        cachedInputTokens: body.usage.input_tokens_details?.cached_tokens ?? 0, outputTokens: body.usage.output_tokens,
        cacheWriteTokens: body.usage.input_tokens_details?.cache_write_tokens, reasoningTokens: body.usage.output_tokens_details?.reasoning_tokens,
        serviceTier: body.service_tier } }
    },
  }
}
