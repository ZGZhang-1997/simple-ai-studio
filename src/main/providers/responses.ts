import { net } from 'electron'
import { effectiveThinkingLevel, PROVIDERS } from '@shared/providers'
import type { ChatHistoryItem, ChatParams, ChatRequest, ProviderConfig, Source, Usage } from '@shared/types'
import { fileText, prepareSegments } from './attachments'
import { errorMessage, readError, readJson, readSse } from './http'
import type { ChatProvider, EmitFn } from './types'

/**
 * 使用 Responses API 的厂商：OpenAI，以及提供兼容接口的厂商。
 * 请求和返回的格式相同，不同之处写在这里；各厂商见 responsesVendors.ts。
 */
export interface ResponsesVendor {
  id: string
  /** 已开启的服务端工具（tools 中各项的 type） */
  tools(p: ChatParams): string[]
  /** 该模型的思考内容默认不返回，需要在请求中要求返回摘要 */
  askSummary?(model: string): boolean
  /** 请求中的其他字段 */
  extra?(p: ChatParams): Record<string, unknown>
  /** 模型列表的地址；默认为 API 地址加 /models */
  modelsUrl?(base: string): string
  /** 模型列表中的模型能否用于对话；默认都能 */
  usable?(model: string): boolean
  /** 模型列表可能不全：补上列表中没有的默认模型 */
  listIncomplete?: boolean
}

interface SearchAction {
  type?: string
  query?: string
  queries?: string[]
  url?: string | null
  /** 搜索到的网页：Kimi、Qwen */
  sources?: SearchHit[] | null
}

interface SearchHit {
  url?: string
  link?: string
  title?: string
}

interface Annotation {
  type?: string
  url?: string
  title?: string
}

interface OutputItem {
  type?: string
  /** GPT：commentary 为调用工具前后的进度说明，final_answer 为正式回答 */
  phase?: string
  action?: SearchAction | null
  content?: { type?: string; text?: string; annotations?: Annotation[] | null }[]
  /** GLM：搜索到的网页 */
  result?: SearchHit[] | null
  /** Qwen：读取的网页 */
  urls?: string[] | null
  /** Grok：在 X 上搜索时的工具名称和参数（JSON） */
  name?: string
  input?: string
}

interface ApiResponse {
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

interface ApiEvent {
  type?: string
  delta?: string
  output_index?: number
  item?: OutputItem
  annotation?: Annotation
  response?: ApiResponse
}

async function userContent(sessionId: string, providerId: string, h: ChatHistoryItem): Promise<unknown[]> {
  const segments = await prepareSegments(sessionId, providerId, h)
  return segments.map((s) => {
    if (s.type === 'text') return { type: 'input_text', text: s.text }
    const { att } = s
    if (att.kind === 'text') return { type: 'input_text', text: fileText(s.data) }
    const url = `data:${att.mimeType};base64,${s.data.toString('base64')}`
    return att.kind === 'image'
      ? { type: 'input_image', image_url: url }
      : { type: 'input_file', filename: att.name, file_data: url }
  })
}

async function buildInput(req: ChatRequest): Promise<unknown[]> {
  const input: unknown[] = []
  for (const h of req.history) {
    if (h.role === 'user') {
      const content = await userContent(req.sessionId, req.params.providerId, h)
      input.push({ type: 'message', role: 'user', content })
    } else if (h.text.trim()) input.push({ type: 'message', role: 'assistant', content: h.text })
  }
  return input
}

/** 在 X 上搜索的关键词 */
function xQuery(item: OutputItem): string {
  try {
    return item.name?.startsWith('x_') ? ((JSON.parse(item.input ?? '') as { query?: string }).query ?? '') : ''
  } catch {
    return ''
  }
}

/** 搜索和读网页的进度，显示在思考过程中 */
function progressText(item: OutputItem): string {
  const { type, action } = item
  if (type === 'web_search_call') {
    const queries = action?.queries?.length ? action.queries.join('；') : action?.query
    if (action?.type === 'search' && queries) return `[联网搜索] ${queries}`
    if (action?.type === 'open_page' && action.url) return `[读取网页] ${action.url}`
  }
  if (type === 'web_extractor_call' && item.urls?.length) return `[读取网页] ${item.urls.join('；')}`
  const query = type === 'custom_tool_call' ? xQuery(item) : ''
  return query ? `[X 搜索] ${query}` : ''
}

/** 参考来源：接口标明了引用的网页时只列这些，否则列出搜索到和读取过的网页 */
class Sources {
  private cited = new Map<string, Source>()
  private found = new Map<string, Source>()

  private add(to: Map<string, Source>, url: string | undefined, title: string | undefined): void {
    // Grok 的标题只是序号，用网址代替
    if (url && !to.has(url)) to.set(url, { uri: url, title: title && !/^\d+$/.test(title) ? title : url })
  }

  cite(a: Annotation | undefined): void {
    if (a?.type === 'url_citation') this.add(this.cited, a.url, a.title)
  }

  collect(item: OutputItem): void {
    if (item.type === 'web_search_call') {
      for (const s of [item.action?.sources, item.result].flat()) this.add(this.found, s?.url ?? s?.link, s?.title)
    }
    if (item.type === 'web_extractor_call') for (const url of item.urls ?? []) this.add(this.found, url, undefined)
    if (item.type === 'message') for (const a of item.content?.flatMap((c) => c.annotations ?? []) ?? []) this.cite(a)
  }

  list(): Source[] {
    return [...(this.cited.size ? this.cited : this.found).values()]
  }
}

export function responsesProvider(vendor: ResponsesVendor): ChatProvider {
  const meta = PROVIDERS[vendor.id]

  const apiBase = (config: ProviderConfig): string => (config.baseUrl.trim() || meta.baseUrl).replace(/\/+$/, '')

  const headers = (config: ProviderConfig): Record<string, string> => {
    if (!config.apiKey.trim()) throw new Error(`尚未配置 ${meta.name} API Key，请在 设置 → 模型api配置 中填写`)
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` }
  }

  function buildBody(req: ChatRequest, input: unknown[], askSummary: boolean): Record<string, unknown> {
    const { params } = req
    // 每次都传完整的对话，不需要在厂商的服务器上保存（有的默认保存 30 天）
    const body: Record<string, unknown> = { model: params.model, input, stream: true, store: false }
    if (req.systemInstruction?.trim()) body.instructions = req.systemInstruction
    const reasoning: Record<string, unknown> = {}
    const effort = effectiveThinkingLevel(params)
    if (effort) reasoning.effort = effort
    if (askSummary) reasoning.summary = 'auto'
    if (Object.keys(reasoning).length) body.reasoning = reasoning
    const tools = vendor.tools(params)
    if (tools.length) body.tools = tools.map((type) => ({ type }))
    return { ...body, ...vendor.extra?.(params) }
  }

  return {
    id: vendor.id,

    async listModels(config) {
      const base = apiBase(config)
      const res = await net.fetch(vendor.modelsUrl?.(base) ?? `${base}/models`, { headers: headers(config) })
      type Item = { id: string; created?: number }
      const j = await readJson<{ data?: Item[]; models?: Item[] }>(res)
      // 接口不提供显示名称
      const names = new Map(meta.models.map((m) => [m.id, m.name]))
      const list = (j.data ?? j.models ?? [])
        .filter((m) => vendor.usable?.(m.id) ?? true)
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map((m) => ({ id: m.id, name: names.get(m.id) ?? m.id }))
      const missing = vendor.listIncomplete ? meta.models.filter((m) => !list.some((l) => l.id === m.id)) : []
      return [...list, ...missing]
    },

    async streamChat(req: ChatRequest, emit: EmitFn, signal: AbortSignal) {
      const { requestId, provider, params } = req
      const input = await buildInput(req)
      const post = (askSummary: boolean): Promise<Response> =>
        net.fetch(`${apiBase(provider)}/responses`, {
          method: 'POST',
          headers: headers(provider),
          body: JSON.stringify(buildBody(req, input, askSummary)),
          signal
        })
      const askSummary = vendor.askSummary?.(params.model) ?? false
      let res = await post(askSummary)
      if (askSummary && res.status === 400) {
        // 有的模型或未经验证的账号不能获取思考摘要：不要求摘要再试一次
        const error = await readError(res)
        if (!/summar/i.test(error)) throw new Error(error)
        res = await post(false)
      }
      if (!res.ok || !res.body) throw new Error(await readError(res))
      if (/\bjson\b/i.test(res.headers.get('content-type') ?? '')) {
        // 没有返回数据流：GLM 的错误可能以 HTTP 200 返回
        const body = await res.text()
        throw new Error(errorMessage(body) ?? `接口没有返回数据流：${body.slice(0, 500)}`)
      }

      let final: ApiResponse | undefined
      const sources = new Sources()
      /** 进度说明所在的输出项 */
      const commentary = new Set<number>()
      let gotText = false
      let gotThought = false
      let textItem: number | undefined
      let newThought = false

      const emitThought = (thought: string): void => {
        emit({ requestId, type: 'delta', thought: newThought && gotThought ? `\n\n${thought}` : thought })
        gotThought = true
        newThought = false
      }

      await readSse(res.body, (data) => {
        if (data === '[DONE]') return
        let e: ApiEvent
        try {
          e = JSON.parse(data)
        } catch {
          return
        }
        const index = e.output_index ?? 0
        switch (e.type) {
          case 'response.output_item.added':
            if (e.item?.phase === 'commentary') commentary.add(index)
            if (e.item?.phase === 'commentary' || e.item?.type === 'reasoning') newThought = true
            break
          case 'response.output_item.done': {
            if (!e.item) break
            sources.collect(e.item)
            const progress = progressText(e.item)
            if (progress) {
              newThought = true
              emitThought(progress)
              newThought = true
            }
            break
          }
          case 'response.reasoning_summary_part.added':
            newThought = true
            break
          // 思考内容：前者为摘要，后者为全文，各厂商只返回其中一种
          case 'response.reasoning_summary_text.delta':
          case 'response.reasoning_text.delta':
            if (e.delta) emitThought(e.delta)
            break
          case 'response.output_text.delta':
          case 'response.refusal.delta':
            if (!e.delta) break
            if (commentary.has(index)) {
              emitThought(e.delta)
              break
            }
            // 前后两段回答之间隔着工具调用：另起一段
            emit({ requestId, type: 'delta', text: gotText && textItem !== index ? `\n\n${e.delta}` : e.delta })
            gotText = true
            textItem = index
            break
          case 'response.output_text.annotation.added':
            sources.cite(e.annotation)
            break
          case 'response.completed':
          case 'response.incomplete':
            final = e.response ?? {}
            final.output?.forEach((item) => sources.collect(item))
            break
          case 'response.failed':
            throw new Error(e.response?.error?.message || '生成失败')
          case 'error':
            throw new Error(errorMessage(data) ?? '生成失败')
          default: {
            // 没有类型的只可能是错误
            const error = e.type ? undefined : errorMessage(data)
            if (error) throw new Error(error)
          }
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
      emit({ requestId, type: 'done', usage, finishReason: reason ?? final.status, sources: sources.list() })
    },

    async test(config, model) {
      const res = await net.fetch(`${apiBase(config)}/responses`, {
        method: 'POST',
        headers: headers(config),
        body: JSON.stringify({ model, input: 'Hi', store: false })
      })
      const j = await readJson<ApiResponse>(res)
      const text = (j.output ?? [])
        .flatMap((o) => (o.type === 'message' ? (o.content ?? []) : []))
        .map((c) => c.text ?? '')
        .join('')
      return text.trim() || '(连接成功)'
    }
  }
}
