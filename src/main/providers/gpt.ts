import { net } from 'electron'
import { effectiveThinkingLevel, PROVIDERS, thinkingSpec } from '@shared/providers'
import type { ChatHistoryItem, ChatRequest, ProviderConfig, Source, Usage } from '@shared/types'
import { fileText, prepareSegments } from './attachments'
import { readError, readSse } from './http'
import type { ChatProvider, EmitFn } from './types'

function apiBase(config: ProviderConfig): string {
  return (config.baseUrl.trim() || PROVIDERS.gpt.baseUrl).replace(/\/+$/, '')
}

function headers(config: ProviderConfig): Record<string, string> {
  if (!config.apiKey.trim()) throw new Error('尚未配置 GPT API Key，请在 设置 → 模型api配置 中填写')
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` }
}

/** 模型列表接口返回所有类型的模型：去掉向量、语音、图片等不能对话的 */
const NOT_CHAT_RE =
  /embedding|moderation|tts|whisper|transcribe|translate|realtime|audio|voice|gpt-live|image|dall-e|sora|davinci|babbage|instruct|search-(api|preview)|computer-use/i

async function userContent(sessionId: string, h: ChatHistoryItem): Promise<unknown[]> {
  const segments = await prepareSegments(sessionId, 'gpt', h)
  return segments.map((s) => {
    if (s.type === 'text') return { type: 'input_text', text: s.text }
    const { att } = s
    if (att.kind === 'text') return { type: 'input_text', text: fileText(s.data) }
    const url = `data:${att.mimeType};base64,${s.data.toString('base64')}`
    return att.kind === 'image'
      ? { type: 'input_image', image_url: url, detail: 'auto' }
      : { type: 'input_file', filename: att.name, file_data: url }
  })
}

async function buildInput(req: ChatRequest): Promise<unknown[]> {
  const input: unknown[] = []
  for (const h of req.history) {
    if (h.role === 'user') input.push({ role: 'user', content: await userContent(req.sessionId, h) })
    else if (h.text.trim()) input.push({ role: 'assistant', content: h.text })
  }
  return input
}

function buildBody(req: ChatRequest, input: unknown[], includeThoughts: boolean): Record<string, unknown> {
  const { params } = req
  // 每次都传完整的对话，不需要在 OpenAI 的服务器上保存（默认会保存 30 天）
  const body: Record<string, unknown> = { model: params.model, input, stream: true, store: false }
  if (req.systemInstruction?.trim()) body.instructions = req.systemInstruction
  const reasoning: Record<string, unknown> = {}
  const effort = effectiveThinkingLevel(params)
  if (effort) reasoning.effort = effort
  // 默认不返回思考内容的摘要，需要明确要求
  if (includeThoughts) reasoning.summary = 'auto'
  if (Object.keys(reasoning).length) body.reasoning = reasoning
  if (params.gptSearch) body.tools = [{ type: 'web_search' }]
  return body
}

interface SearchAction {
  type?: string
  query?: string
  queries?: string[]
  url?: string | null
}

interface OutputItem {
  type?: string
  /** commentary 为调用工具前后的进度说明，final_answer 为正式回答 */
  phase?: string
  action?: SearchAction
  content?: { type?: string; text?: string }[]
}

interface GptResponse {
  status?: string
  output?: OutputItem[]
  error?: { message?: string } | null
  incomplete_details?: { reason?: string } | null
  usage?: {
    input_tokens?: number
    output_tokens?: number
    total_tokens?: number
    output_tokens_details?: { reasoning_tokens?: number }
  } | null
}

interface GptEvent {
  type?: string
  delta?: string
  output_index?: number
  item?: OutputItem
  annotation?: { type?: string; url?: string; title?: string }
  response?: GptResponse
  message?: string
  error?: { message?: string }
}

/** 搜索和读网页的进度，显示在思考过程中 */
function actionText(a: SearchAction | undefined): string {
  const queries = a?.queries?.length ? a.queries.join('；') : a?.query
  if (a?.type === 'search' && queries) return `[联网搜索] ${queries}`
  if (a?.type === 'open_page' && a.url) return `[读取网页] ${a.url}`
  return ''
}

export const gptProvider: ChatProvider = {
  id: 'gpt',

  async listModels(config) {
    const res = await net.fetch(`${apiBase(config)}/models`, { headers: headers(config) })
    if (!res.ok) throw new Error(await readError(res))
    const j = (await res.json()) as { data?: { id: string; created?: number }[] }
    // 接口不提供显示名称
    const names = new Map(PROVIDERS.gpt.models.map((m) => [m.id, m.name]))
    return (j.data ?? [])
      .filter((m) => !NOT_CHAT_RE.test(m.id))
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
      .map((m) => ({ id: m.id, name: names.get(m.id) ?? m.id }))
  },

  async streamChat(req: ChatRequest, emit: EmitFn, signal: AbortSignal) {
    const { requestId, provider, params } = req
    const input = await buildInput(req)
    const post = (includeThoughts: boolean): Promise<Response> =>
      net.fetch(`${apiBase(provider)}/responses`, {
        method: 'POST',
        headers: headers(provider),
        body: JSON.stringify(buildBody(req, input, includeThoughts)),
        signal
      })
    const thinking = thinkingSpec('gpt', params.model) !== null
    let res = await post(thinking)
    if (thinking && res.status === 400) {
      // 有的模型或未经验证的账号不能获取思考摘要：不要求摘要再试一次
      const error = await readError(res)
      if (!/summar/i.test(error)) throw new Error(error)
      res = await post(false)
    }
    if (!res.ok || !res.body) throw new Error(await readError(res))

    let final: GptResponse | undefined
    const sources = new Map<string, Source>()
    /** 进度说明所在的输出项 */
    const commentary = new Set<number>()
    let gotText = false
    let gotThought = false
    let textItem: number | undefined
    let newThought = false

    const emitThought = (thought: string, newBlock: boolean): void => {
      emit({ requestId, type: 'delta', thought: newBlock && gotThought ? `\n\n${thought}` : thought })
      gotThought = true
    }

    await readSse(res.body, (data) => {
      if (data === '[DONE]') return
      let e: GptEvent
      try {
        e = JSON.parse(data)
      } catch {
        return
      }
      const index = e.output_index ?? 0
      switch (e.type) {
        case 'response.output_item.added':
          if (e.item?.phase === 'commentary') {
            commentary.add(index)
            newThought = true
          }
          break
        case 'response.output_item.done':
          if (e.item?.type === 'web_search_call') {
            const progress = actionText(e.item.action)
            if (progress) emitThought(progress, true)
          }
          break
        case 'response.reasoning_summary_part.added':
          newThought = true
          break
        case 'response.reasoning_summary_text.delta':
          if (e.delta) {
            emitThought(e.delta, newThought)
            newThought = false
          }
          break
        case 'response.output_text.delta':
        case 'response.refusal.delta':
          if (!e.delta) break
          if (commentary.has(index)) {
            emitThought(e.delta, newThought)
            newThought = false
            break
          }
          // 前后两段回答之间隔着工具调用：另起一段
          emit({ requestId, type: 'delta', text: gotText && textItem !== index ? `\n\n${e.delta}` : e.delta })
          gotText = true
          textItem = index
          break
        case 'response.output_text.annotation.added':
          if (e.annotation?.type === 'url_citation' && e.annotation.url) {
            const { url, title } = e.annotation
            sources.set(url, { uri: url, title: title || url })
          }
          break
        case 'response.completed':
        case 'response.incomplete':
          final = e.response ?? {}
          break
        case 'response.failed':
          throw new Error(e.response?.error?.message || '生成失败')
        case 'error':
          throw new Error(e.message || e.error?.message || '生成失败')
      }
    })

    if (!final) throw new Error('连接提前中断，回复不完整')
    const reason = final.incomplete_details?.reason
    if (reason === 'content_filter') throw new Error('内容被安全策略拦截')
    if (!gotText) {
      throw new Error(
        reason === 'max_output_tokens'
          ? '模型未返回内容：思考过程已达到输出长度上限'
          : `模型未返回内容（结束原因：${reason ?? final.status ?? '未知'}）`
      )
    }
    const u = final.usage
    const thoughts = u?.output_tokens_details?.reasoning_tokens
    const usage: Usage | undefined = u
      ? {
          promptTokens: u.input_tokens,
          // output_tokens 包含思考部分，与其他厂商的统计口径统一为不含思考
          outputTokens: u.output_tokens != null ? u.output_tokens - (thoughts ?? 0) : undefined,
          thoughtsTokens: thoughts,
          totalTokens: u.total_tokens
        }
      : undefined
    emit({ requestId, type: 'done', usage, finishReason: reason ?? final.status, sources: [...sources.values()] })
  },

  async test(config, model) {
    const res = await net.fetch(`${apiBase(config)}/responses`, {
      method: 'POST',
      headers: headers(config),
      body: JSON.stringify({ model, input: 'Hi', store: false })
    })
    if (!res.ok) throw new Error(await readError(res))
    const j = (await res.json()) as GptResponse
    const text = (j.output ?? [])
      .flatMap((o) => (o.type === 'message' ? (o.content ?? []) : []))
      .map((c) => c.text ?? '')
      .join('')
    return text.trim() || '(连接成功)'
  }
}
