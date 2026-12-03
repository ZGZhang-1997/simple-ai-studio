import { net } from 'electron'
import { PROVIDERS } from '@shared/providers'
import type { ChatRequest, ProviderConfig, Usage } from '@shared/types'
import { readError, readSse } from './http'
import type { ChatProvider, EmitFn } from './types'

function apiBase(config: ProviderConfig): string {
  return (config.baseUrl.trim() || PROVIDERS.deepseek.baseUrl).replace(/\/+$/, '')
}

function headers(config: ProviderConfig): Record<string, string> {
  if (!config.apiKey.trim()) throw new Error('尚未配置 DeepSeek API Key，请在 设置 → 模型配置 中填写')
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` }
}

function buildBody(req: ChatRequest): Record<string, unknown> {
  const { params } = req
  // 未使用工具调用时，多轮对话不需要回传 reasoning_content
  const messages = req.history.map((h) => ({ role: h.role === 'model' ? 'assistant' : 'user', content: h.text }))
  if (req.systemInstruction?.trim()) messages.unshift({ role: 'system', content: req.systemInstruction })

  const body: Record<string, unknown> = {
    model: params.model,
    messages,
    stream: true,
    stream_options: { include_usage: true }
  }
  if (params.temperature != null) body.temperature = params.temperature
  if (params.topP != null) body.top_p = params.topP
  if (params.maxOutputTokens != null) body.max_tokens = params.maxOutputTokens
  if (params.reasoningEffort) body.reasoning_effort = params.reasoningEffort
  const stops = params.stopSequences.filter((s) => s.length > 0)
  if (stops.length) body.stop = stops
  return body
}

interface DeepSeekChunk {
  choices?: {
    delta?: { content?: string | null; reasoning_content?: string | null }
    message?: { content?: string | null }
    finish_reason?: string | null
  }[]
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
    completion_tokens_details?: { reasoning_tokens?: number }
  } | null
  error?: { message?: string }
}

/** 这些结束原因表示回复不完整，按错误提示；length（达到长度上限）视为正常结束 */
const ABNORMAL_FINISH: Record<string, string> = {
  content_filter: '内容被安全策略拦截',
  insufficient_system_resource: 'DeepSeek 系统资源不足，生成中断',
  aborted: '生成被服务端中止'
}

export const deepseekProvider: ChatProvider = {
  id: 'deepseek',

  async listModels(config) {
    const res = await net.fetch(`${apiBase(config)}/models`, { headers: headers(config) })
    if (!res.ok) throw new Error(await readError(res))
    const j = (await res.json()) as { data?: { id: string; name?: string }[] }
    return (j.data ?? []).map((m) => ({ id: m.id, name: m.name || m.id }))
  },

  async streamChat(req: ChatRequest, emit: EmitFn, signal: AbortSignal) {
    const { requestId, provider, params } = req
    const res = await net.fetch(`${apiBase(provider)}/chat/completions`, {
      method: 'POST',
      headers: headers(provider),
      body: JSON.stringify(buildBody(req)),
      signal
    })
    if (!res.ok || !res.body) throw new Error(await readError(res))

    let usage: Usage | undefined
    let finishReason: string | undefined
    let gotText = false

    await readSse(res.body, (data) => {
      if (data === '[DONE]') return
      let chunk: DeepSeekChunk
      try {
        chunk = JSON.parse(data)
      } catch {
        return
      }
      if (chunk.error?.message) throw new Error(chunk.error.message)
      const choice = chunk.choices?.[0]
      const thought = choice?.delta?.reasoning_content
      const text = choice?.delta?.content
      if (thought && params.includeThoughts) emit({ requestId, type: 'delta', thought })
      if (text) {
        gotText = true
        emit({ requestId, type: 'delta', text })
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason
      if (chunk.usage) {
        const u = chunk.usage
        const thoughts = u.completion_tokens_details?.reasoning_tokens
        usage = {
          promptTokens: u.prompt_tokens,
          // completion_tokens 包含思考部分，与 Gemini 的统计口径统一为不含思考
          outputTokens: u.completion_tokens != null ? u.completion_tokens - (thoughts ?? 0) : undefined,
          thoughtsTokens: thoughts,
          totalTokens: u.total_tokens
        }
      }
    })

    if (finishReason && ABNORMAL_FINISH[finishReason]) throw new Error(ABNORMAL_FINISH[finishReason])
    if (!gotText && finishReason !== 'stop') {
      throw new Error(
        finishReason === 'length'
          ? '模型未返回内容：思考过程已用完最大输出 Tokens，请调大该参数或降低思考强度'
          : `模型未返回内容（结束原因：${finishReason ?? '连接提前中断'}）`
      )
    }
    emit({ requestId, type: 'done', usage, finishReason })
  },

  async test(config, model) {
    const res = await net.fetch(`${apiBase(config)}/chat/completions`, {
      method: 'POST',
      headers: headers(config),
      // 关闭思考以便尽快得到回复
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Hi' }], reasoning_effort: 'none' })
    })
    if (!res.ok) throw new Error(await readError(res))
    const j = (await res.json()) as DeepSeekChunk
    return j.choices?.[0]?.message?.content?.trim() || '(连接成功)'
  }
}
