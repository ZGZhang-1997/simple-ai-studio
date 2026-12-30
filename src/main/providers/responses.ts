import { net } from 'electron'
import { fileRules } from '@shared/attachments'
import { effectiveThinkingLevel, PROVIDERS } from '@shared/providers'
import type { Attachment, ChatHistoryItem, ChatParams, ChatRequest, ProviderConfig, Source, Usage } from '@shared/types'
import { fileText, prepareSegments } from './attachments'
import { codeNote, imageType, loadCodeFiles, outputNote, type CodeFile } from './codeExecution'
import {
  apiBase,
  bearer,
  errorInfo,
  errorMessage,
  readError,
  readJson,
  readSse,
  RequestError,
  requestError,
  streamBody
} from './http'
import type { ChatProvider, EmitFn } from './types'

/**
 * 使用 Responses API 的厂商：OpenAI，以及提供兼容接口的厂商。
 * 请求和返回的格式相同，不同之处写在这里；各厂商见 responsesVendors.ts 和 deepseek.ts。
 */
export interface ResponsesVendor {
  id: string
  /** 已开启的服务端工具：tools 中的各项，只有 type 的写 type 即可 */
  tools(p: ChatParams): (string | Record<string, unknown>)[]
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
  /** 文件（图片除外）先上传再引用，返回文件 ID；默认内嵌在请求中 */
  uploadFile?(req: ChatRequest, att: Attachment, data: Buffer, signal: AbortSignal): Promise<string>
  /** 开始调用工具时就给出完整的搜索内容，随即显示；默认等调用结束（有的开始时只是占位的文字） */
  liveProgress?(model: string): boolean
  /** 随回复保存、之后各轮需要回传的输出项 */
  keep?(item: OutputItem): boolean
  /** 由保存的内容得到需要回传的输出项，放在该轮回复的正文之前 */
  replay?(saved: unknown): unknown[]
  /** 参考来源只列回答中引用的网页；默认没有引用时列出搜索到的 */
  citedOnly?(model: string): boolean
  /** 接口返回的错误改为更明确的说明 */
  explainError?(error: RequestError): string | undefined
  /** 测试连接时请求中的其他字段 */
  testExtra?: Record<string, unknown>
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
  /** GPT：代码生成的文件 */
  container_id?: string
  file_id?: string
  filename?: string
}

export interface OutputItem {
  type?: string
  status?: string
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
  /** 代码执行的代码与输出 */
  code?: string | null
  outputs?: { type?: string; logs?: string; url?: string }[] | null
}

interface ApiResponse {
  status?: string
  output?: OutputItem[]
  error?: { message?: string; code?: string } | null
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

async function userContent(
  vendor: ResponsesVendor,
  req: ChatRequest,
  h: ChatHistoryItem,
  signal: AbortSignal
): Promise<unknown[]> {
  const content: unknown[] = []
  for (const s of await prepareSegments(req.sessionId, fileRules(req.provider), h)) {
    if (s.type === 'text') {
      content.push({ type: 'input_text', text: s.text })
      continue
    }
    const { att, data } = s
    const url = (): string => `data:${att.mimeType};base64,${data.toString('base64')}`
    if (att.kind === 'image') content.push({ type: 'input_image', image_url: url() })
    else if (vendor.uploadFile) {
      content.push({ type: 'input_file', file_id: await vendor.uploadFile(req, att, data, signal) })
    } else if (att.kind === 'text') content.push({ type: 'input_text', text: fileText(data) })
    else content.push({ type: 'input_file', filename: att.name, file_data: url() })
  }
  return content
}

async function buildInput(vendor: ResponsesVendor, req: ChatRequest, signal: AbortSignal): Promise<unknown[]> {
  const input: unknown[] = []
  for (const h of req.history) {
    if (h.role === 'user') {
      input.push({ type: 'message', role: 'user', content: await userContent(vendor, req, h, signal) })
      continue
    }
    if (h.toolCalls) input.push(...(vendor.replay?.(h.toolCalls) ?? []))
    if (h.text.trim()) input.push({ type: 'message', role: 'assistant', content: h.text })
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

/** 搜索、读网页和代码执行的过程，显示在思考过程中 */
function progressText(item: OutputItem): string {
  const { type, action } = item
  if (type === 'web_search_call') {
    const queries = action?.queries?.length ? action.queries.join('；') : action?.query
    if (action?.type === 'search' && queries) return `[联网搜索] ${queries}`
    if (action?.type === 'open_page' && action.url) return `[读取网页] ${action.url}`
  }
  if (type === 'web_extractor_call' && item.urls?.length) return `[读取网页] ${item.urls.join('；')}`
  if (type === 'code_interpreter_call' && item.code) {
    const logs = (item.outputs ?? []).map((o) => o.logs ?? '').join('')
    // 有的接口不返回输出
    const output = item.outputs || item.status === 'failed' ? outputNote(logs, item.status === 'failed') : ''
    return `${codeNote('python', item.code)}${output}`.trimEnd()
  }
  const query = type === 'custom_tool_call' ? xQuery(item) : ''
  return query ? `[X 搜索] ${query}` : ''
}

/** 参考来源：接口标明了引用的网页时只列这些，否则列出搜索到和读取过的网页（citedOnly 时不列） */
class Sources {
  private cited = new Map<string, Source>()
  private found = new Map<string, Source>()

  constructor(private citedOnly = false) {}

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
    return [...(this.cited.size || this.citedOnly ? this.cited : this.found).values()]
  }
}

/** 代码生成的文件：代码输出的图片，以及回答中引用的运行环境中的文件 */
class GeneratedFiles {
  private files = new Map<string, CodeFile>()

  constructor(private config: ProviderConfig) {}

  cite(a: Annotation | undefined): void {
    const { type, container_id, file_id, filename } = a ?? {}
    if (type !== 'container_file_citation' || !container_id || !file_id) return
    const name = filename || file_id
    this.files.set(file_id, {
      name,
      mimeType: imageType(name),
      load: (signal) =>
        download(`${apiBase(this.config)}/containers/${container_id}/files/${file_id}/content`, signal, this.config)
    })
  }

  collect(item: OutputItem): void {
    for (const { type, url } of item.outputs ?? []) {
      if (type !== 'image' || !url) continue
      const mimeType = /^data:(image\/[\w.+-]+)/.exec(url)?.[1] ?? imageType(url.split('?')[0]) ?? 'image/png'
      this.files.set(url, { name: '代码输出的图片', mimeType, load: (signal) => download(url, signal) })
    }
    if (item.type === 'message') for (const a of item.content?.flatMap((c) => c.annotations ?? []) ?? []) this.cite(a)
  }

  list(): CodeFile[] {
    return [...this.files.values()]
  }
}

/** config：地址属于该厂商的接口，需要带上 API Key */
async function download(url: string, signal: AbortSignal, config?: ProviderConfig): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) return new Uint8Array(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')).buffer
  const res = await net.fetch(url, { headers: config ? bearer(config) : {}, signal })
  if (!res.ok) throw new Error(await readError(res))
  return res.arrayBuffer()
}

export function responsesProvider(vendor: ResponsesVendor): ChatProvider {
  const headers = (config: ProviderConfig): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...bearer(config)
  })

  /** 请求失败时的错误 */
  const failure = (error: RequestError): RequestError => {
    const text = vendor.explainError?.(error)
    return text ? new RequestError(text, error) : error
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
    if (tools.length) body.tools = tools.map((t) => (typeof t === 'string' ? { type: t } : t))
    return { ...body, ...vendor.extra?.(params) }
  }

  return {
    id: vendor.id,

    async listModels(config) {
      const base = apiBase(config)
      const res = await net.fetch(vendor.modelsUrl?.(base) ?? `${base}/models`, { headers: headers(config) })
      type Item = { id: string; name?: string; created?: number }
      const j = await readJson<{ data?: Item[]; models?: Item[] }>(res)
      // 多数接口不提供显示名称
      const known = PROVIDERS[config.id]?.models ?? []
      const names = new Map(known.map((m) => [m.id, m.name]))
      const list = (j.data ?? j.models ?? [])
        .filter((m) => vendor.usable?.(m.id) ?? true)
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map((m) => ({ id: m.id, name: names.get(m.id) || m.name || m.id }))
      const missing = vendor.listIncomplete ? known.filter((m) => !list.some((l) => l.id === m.id)) : []
      return [...list, ...missing]
    },

    async streamChat(req: ChatRequest, emit: EmitFn, signal: AbortSignal) {
      const { requestId, provider, params } = req
      const input = await buildInput(vendor, req, signal)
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
        const error = await requestError(res)
        if (!/summar|reasoning/i.test(`${error.message} ${error.param}`)) throw failure(error)
        res = await post(false)
      }
      if (!res.ok) throw failure(await requestError(res))
      const stream = await streamBody(res)

      let final: ApiResponse | undefined
      const sources = new Sources(vendor.citedOnly?.(params.model))
      const files = new GeneratedFiles(provider)
      const liveProgress = vendor.liveProgress?.(params.model) ?? false
      /** 需要随回复保存的输出项 */
      const kept: OutputItem[] = []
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

      const emitProgress = (item: OutputItem): void => {
        const progress = progressText(item)
        if (!progress) return
        newThought = true
        emitThought(progress)
        newThought = true
      }

      await readSse(stream, (data) => {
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
            if (e.item && liveProgress) emitProgress(e.item)
            break
          case 'response.output_item.done':
            if (!e.item) break
            sources.collect(e.item)
            files.collect(e.item)
            if (vendor.keep?.(e.item)) kept[index] = e.item
            if (!liveProgress) emitProgress(e.item)
            break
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
            files.cite(e.annotation)
            break
          case 'response.completed':
          case 'response.incomplete':
            final = e.response ?? {}
            final.output?.forEach((item) => {
              sources.collect(item)
              files.collect(item)
            })
            break
          case 'response.failed': {
            const { message, code } = e.response?.error ?? {}
            throw failure(new RequestError(message || '生成失败', { code }))
          }
          case 'error':
            throw failure(new RequestError(errorMessage(data) ?? '生成失败', errorInfo(data)))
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
      const { images, notes } = await loadCodeFiles(files.list(), signal)
      for (const image of images) emit({ requestId, type: 'delta', image })
      for (const note of notes) {
        newThought = true
        emitThought(note)
      }
      if (!gotText && !images.length) {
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
      const toolCalls = kept.filter(Boolean)
      emit({
        requestId,
        type: 'done',
        usage,
        finishReason: reason ?? final.status,
        sources: sources.list(),
        ...(toolCalls.length ? { toolCalls } : {})
      })
    },

    async test(config, model) {
      const res = await net.fetch(`${apiBase(config)}/responses`, {
        method: 'POST',
        headers: headers(config),
        body: JSON.stringify({ model, input: 'Hi', store: false, ...vendor.testExtra })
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
