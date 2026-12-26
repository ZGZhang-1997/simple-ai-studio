import { net } from 'electron'
import { effectiveThinkingLevel } from '@shared/providers'
import type { ChatHistoryItem, ChatRequest, ProviderConfig, Source, Usage } from '@shared/types'
import { fileText, prepareSegments } from './attachments'
import { apiBase, bearer, readError, readJson, readSse, streamBody } from './http'
import type { ChatProvider, EmitFn } from './types'

interface Message {
  content?: string | null
  /** 思考内容：多数厂商用前者，OpenRouter、Ollama 等用后者 */
  reasoning_content?: string | null
  reasoning?: string | null
  annotations?: { url_citation?: { url?: string; title?: string } }[] | null
}

interface Chunk {
  choices?: { delta?: Message; message?: Message; finish_reason?: string | null }[]
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
    completion_tokens_details?: { reasoning_tokens?: number } | null
  } | null
  error?: { message?: string } | string
}

const headers = (config: ProviderConfig): Record<string, string> => ({
  'Content-Type': 'application/json',
  ...bearer(config)
})

/** 提问的内容：只有文字时直接传文字（有的服务不支持分段），有图片等时分段 */
async function userContent(sessionId: string, h: ChatHistoryItem): Promise<unknown> {
  const parts = (await prepareSegments(sessionId, 'chat', h)).map((s) => {
    if (s.type === 'text') return { type: 'text', text: s.text }
    const { att } = s
    if (att.kind === 'text') return { type: 'text', text: fileText(s.data) }
    const url = `data:${att.mimeType};base64,${s.data.toString('base64')}`
    return att.kind === 'image'
      ? { type: 'image_url', image_url: { url } }
      : { type: 'file', file: { filename: att.name, file_data: url } }
  })
  return parts.every((p) => p.type === 'text') ? parts.map((p) => p.text).join('\n\n') : parts
}

async function buildBody(req: ChatRequest): Promise<Record<string, unknown>> {
  const messages: unknown[] = []
  if (req.systemInstruction?.trim()) messages.push({ role: 'system', content: req.systemInstruction })
  for (const h of req.history) {
    if (h.role === 'user') messages.push({ role: 'user', content: await userContent(req.sessionId, h) })
    else if (h.text.trim()) messages.push({ role: 'assistant', content: h.text })
  }
  const effort = effectiveThinkingLevel(req.params)
  return { model: req.params.model, messages, stream: true, ...(effort ? { reasoning_effort: effort } : {}) }
}

/** 自定义厂商：OpenAI Chat Completions 格式 */
export const chatProvider: ChatProvider = {
  id: 'chat',

  async listModels(config) {
    const res = await net.fetch(`${apiBase(config)}/models`, { headers: headers(config) })
    const j = await readJson<{ data?: { id: string; name?: string }[] }>(res)
    return (j.data ?? []).map((m) => ({ id: m.id, name: m.name || m.id }))
  },

  async streamChat(req: ChatRequest, emit: EmitFn, signal: AbortSignal) {
    const { requestId, provider } = req
    const body = await buildBody(req)
    const post = (extra: Record<string, unknown>): Promise<Response> =>
      net.fetch(`${apiBase(provider)}/chat/completions`, {
        method: 'POST',
        headers: headers(provider),
        body: JSON.stringify({ ...body, ...extra }),
        signal
      })
    let res = await post({ stream_options: { include_usage: true } })
    if (res.status === 400 || res.status === 422) {
      // 有的服务不支持返回用量：不要求用量再试一次
      const error = await readError(res)
      if (!/stream_options|include_usage/i.test(error)) throw new Error(error)
      res = await post({})
    }

    let usage: Usage | undefined
    let finishReason: string | undefined
    let ended = false
    let gotText = false
    const sources = new Map<string, Source>()

    await readSse(await streamBody(res), (data) => {
      if (data === '[DONE]') {
        ended = true
        return
      }
      let chunk: Chunk
      try {
        chunk = JSON.parse(data)
      } catch {
        return
      }
      if (chunk.error) {
        throw new Error((typeof chunk.error === 'string' ? chunk.error : chunk.error.message) || '生成失败')
      }
      const choice = chunk.choices?.[0]
      const thought = choice?.delta?.reasoning_content || choice?.delta?.reasoning
      const text = choice?.delta?.content
      if (typeof thought === 'string' && thought) emit({ requestId, type: 'delta', thought })
      if (typeof text === 'string' && text) {
        gotText = true
        emit({ requestId, type: 'delta', text })
      }
      for (const { url_citation: c } of choice?.delta?.annotations ?? []) {
        if (c?.url) sources.set(c.url, { uri: c.url, title: c.title || c.url })
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason
      if (chunk.usage) {
        const u = chunk.usage
        const thoughts = u.completion_tokens_details?.reasoning_tokens
        usage = {
          promptTokens: u.prompt_tokens,
          // completion_tokens 包含思考部分，与其他厂商的统计口径统一为不含思考
          outputTokens: u.completion_tokens != null ? u.completion_tokens - (thoughts ?? 0) : undefined,
          thoughtsTokens: thoughts,
          totalTokens: u.total_tokens
        }
      }
    })

    if (finishReason === 'content_filter') throw new Error('内容被安全策略拦截')
    if (!finishReason && !ended) throw new Error('连接提前中断，回复不完整')
    if (!gotText) {
      throw new Error(
        finishReason === 'length'
          ? '模型未返回内容：思考过程已达到输出长度上限'
          : `模型未返回内容（结束原因：${finishReason ?? '未知'}）`
      )
    }
    emit({ requestId, type: 'done', usage, finishReason, sources: [...sources.values()] })
  },

  async test(config, model) {
    const res = await net.fetch(`${apiBase(config)}/chat/completions`, {
      method: 'POST',
      headers: headers(config),
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Hi' }] })
    })
    const j = await readJson<Chunk>(res)
    return j.choices?.[0]?.message?.content?.trim() || '(连接成功)'
  }
}
