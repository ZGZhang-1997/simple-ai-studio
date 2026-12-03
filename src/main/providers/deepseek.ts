import { net } from 'electron'
import { PROVIDERS } from '@shared/providers'
import type { ChatRequest, ProviderConfig, Source, Usage } from '@shared/types'
import { readError, readSse } from './http'
import type { ChatProvider, EmitFn } from './types'

function apiBase(config: ProviderConfig): string {
  return (config.baseUrl.trim() || PROVIDERS.deepseek.baseUrl).replace(/\/+$/, '')
}

function headers(config: ProviderConfig): Record<string, string> {
  if (!config.apiKey.trim()) throw new Error('尚未配置 DeepSeek API Key，请在 设置 → 模型api配置 中填写')
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` }
}

function buildBody(req: ChatRequest): Record<string, unknown> {
  const { params } = req
  // 多轮对话不需要回传 reasoning_content，但需原样回传 server_tool_calls 才能保留读过的网页
  const messages: Record<string, unknown>[] = req.history.map((h) =>
    h.role === 'model'
      ? { role: 'assistant', content: h.text, ...(h.toolCalls ? { server_tool_calls: h.toolCalls } : {}) }
      : { role: 'user', content: h.text }
  )
  if (req.systemInstruction?.trim()) messages.unshift({ role: 'system', content: req.systemInstruction })

  const body: Record<string, unknown> = {
    model: params.model,
    messages,
    stream: true,
    stream_options: { include_usage: true }
  }
  // 由 DeepSeek 服务端执行，一次请求内完成
  const tools: { type: string }[] = []
  if (params.webSearch) tools.push({ type: 'deepseek_web_search' })
  if (params.readUrl) tools.push({ type: 'deepseek_read_url' })
  if (tools.length) body.tools = tools
  return body
}

interface ToolAction {
  queries?: string[]
  url?: string
}

interface DeepSeekChunk {
  choices?: {
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      /** 以下两项只在最后一个片段中出现 */
      server_tool_calls?: unknown[] | null
      annotations?: { url_citation?: { url?: string; title?: string } }[] | null
    }
    server_tool_event?: { type?: string; call?: { action?: ToolAction } } | null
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

/** 搜索和读网页的进度，显示在思考过程中 */
function actionText(a: ToolAction | undefined): string {
  if (a?.queries?.length) return `\n\n[联网搜索] ${a.queries.join('；')}\n\n`
  if (a?.url) return `\n\n[读取网页] ${a.url}\n\n`
  return ''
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
    const { requestId, provider } = req
    const res = await net.fetch(`${apiBase(provider)}/chat/completions`, {
      method: 'POST',
      headers: headers(provider),
      body: JSON.stringify(buildBody(req)),
      signal
    })
    if (!res.ok || !res.body) throw new Error(await readError(res))

    let usage: Usage | undefined
    let finishReason: string | undefined
    let toolCalls: unknown
    const sources = new Map<string, Source>()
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
      if (thought) emit({ requestId, type: 'delta', thought })
      if (choice?.server_tool_event?.type === 'call_started') {
        const progress = actionText(choice.server_tool_event.call?.action)
        if (progress) emit({ requestId, type: 'delta', thought: progress })
      }
      if (choice?.delta?.server_tool_calls?.length) toolCalls = choice.delta.server_tool_calls
      for (const { url_citation: c } of choice?.delta?.annotations ?? []) {
        if (c?.url) sources.set(c.url, { uri: c.url, title: c.title || c.url })
      }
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
          ? '模型未返回内容：思考过程已达到输出长度上限'
          : `模型未返回内容（结束原因：${finishReason ?? '连接提前中断'}）`
      )
    }
    emit({ requestId, type: 'done', usage, finishReason, toolCalls, sources: [...sources.values()] })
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
