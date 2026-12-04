import { buildRouterRequest, isManuscript, type Product, type ReadingInput } from './routerReading'
import { hasRuleReview, personalManuscriptIssues } from './personalReadingChecks'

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


export function openAIReadingProvider(env: ReadingProviderEnv) {
  const { OPENAI_API_KEY: key, FILUNE_READING_MODEL: model, FILUNE_READING_PROVIDER: provider = 'openai' } = env
  if (provider !== 'openai' || !key || !model) throw new Error('Reading provider unavailable')
  const maxBytes = Number(env.FILUNE_READING_MAX_REQUEST_BYTES ?? 2_000_000)
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error('Invalid request size limit')
  return {
    name: provider, model,
    async request(product: Product, input: ReadingInput) {
      const body = JSON.stringify(buildRouterRequest(model, product, input))
      if (new TextEncoder().encode(body).length > maxBytes) throw new Error('Reading request exceeds configured byte limit')
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(150_000), body,
      })
      if (!response.ok) throw new Error('Reading provider rejected request')
      const result = await response.json() as ResponseBody
      const content = result.output.flatMap(item => item.type === 'message' ? item.content ?? [] : [])
      let output: unknown
      if (result.status === 'completed' && !content.some(item => item.type === 'refusal')) {
        try { output = JSON.parse(content.filter(item => item.type === 'output_text').map(item => item.text ?? '').join('')) }
        catch { /* Keep usage on malformed responses. */ }
      }
      let manuscript
      let ruleReview: unknown
      let issues = ['manuscript_format']
      if (isManuscript(output)) {
        const { greeting, chapters } = output
        const personal = product === 'single-premium'
        ruleReview = personal && 'ruleReview' in output ? output.ruleReview : undefined
        issues = personal ? personalManuscriptIssues({ greeting, chapters }, input.locale) : []
        if (personal && !hasRuleReview(ruleReview)) issues.push('rule_review_missing')
        if (!issues.length) manuscript = { greeting, chapters }
      }
      return { output: manuscript, ruleReview: hasRuleReview(ruleReview) ? ruleReview : undefined, issues, usage: {
        model: result.model, responseId: result.id, inputTokens: result.usage.input_tokens,
        cachedInputTokens: result.usage.input_tokens_details?.cached_tokens ?? 0, outputTokens: result.usage.output_tokens,
      } }
    },
  }
}
