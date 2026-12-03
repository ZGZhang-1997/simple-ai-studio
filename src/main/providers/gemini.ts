import { net } from 'electron'
import { GEMINI_DEFAULT_BASE_URL } from '@shared/defaults'
import type { ChatParams, ChatRequest, ProviderConfig, Source, Usage } from '@shared/types'
import type { ChatProvider, EmitFn } from './types'

function apiBase(config: ProviderConfig): string {
  return (config.baseUrl.trim() || GEMINI_DEFAULT_BASE_URL).replace(/\/+$/, '')
}

function headers(config: ProviderConfig): Record<string, string> {
  if (!config.apiKey.trim()) throw new Error('尚未配置 Gemini API Key，请在 设置 → 模型服务 中填写')
  return { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey.trim() }
}

async function readError(res: Response): Promise<string> {
  const body = await res.text().catch(() => '')
  try {
    const j = JSON.parse(body)
    const msg = j?.error?.message ?? j?.[0]?.error?.message
    if (msg) return `HTTP ${res.status}: ${msg}`
  } catch {
    /* 非 JSON */
  }
  return `HTTP ${res.status} ${res.statusText}${body ? `: ${body.slice(0, 500)}` : ''}`
}

function buildBody(
  params: ChatParams,
  systemInstruction: string | null,
  contents: unknown[]
): Record<string, unknown> {
  const gc: Record<string, unknown> = {}
  if (params.temperature != null) gc.temperature = params.temperature
  if (params.topP != null) gc.topP = params.topP
  if (params.topK != null) gc.topK = params.topK
  if (params.maxOutputTokens != null) gc.maxOutputTokens = params.maxOutputTokens
  if (params.presencePenalty != null) gc.presencePenalty = params.presencePenalty
  if (params.frequencyPenalty != null) gc.frequencyPenalty = params.frequencyPenalty
  if (params.seed != null) gc.seed = params.seed
  const stops = params.stopSequences.filter((s) => s.length > 0)
  if (stops.length) gc.stopSequences = stops

  const thinking: Record<string, unknown> = {}
  if (params.thinkingLevel) thinking.thinkingLevel = params.thinkingLevel
  else if (params.thinkingBudget != null) thinking.thinkingBudget = params.thinkingBudget
  if (params.includeThoughts) thinking.includeThoughts = true
  if (Object.keys(thinking).length) gc.thinkingConfig = thinking

  const tools: unknown[] = []
  if (params.googleSearch) tools.push({ googleSearch: {} })
  if (params.urlContext) tools.push({ urlContext: {} })

  const body: Record<string, unknown> = { contents }
  if (systemInstruction?.trim()) body.systemInstruction = { parts: [{ text: systemInstruction }] }
  if (Object.keys(gc).length) body.generationConfig = gc
  if (tools.length) body.tools = tools
  return body
}

interface GeminiPart {
  text?: string
  thought?: boolean
}
interface GeminiChunk {
  candidates?: {
    content?: { parts?: GeminiPart[] }
    finishReason?: string
    groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] }
  }[]
  usageMetadata?: {
    promptTokenCount?: number
    candidatesTokenCount?: number
    thoughtsTokenCount?: number
    totalTokenCount?: number
  }
  promptFeedback?: { blockReason?: string }
  error?: { message?: string }
}

/** 逐行解析 SSE 流，对每个 data: 负载调用 onData */
async function readSse(
  body: ReadableStream<Uint8Array>,
  onData: (data: string) => void
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let dataLines: string[] = []
  const flushEvent = (): void => {
    if (dataLines.length) {
      onData(dataLines.join('\n'))
      dataLines = []
    }
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '')
      buf = buf.slice(idx + 1)
      if (line === '') flushEvent()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
  }
  buf += decoder.decode()
  if (buf.startsWith('data:')) dataLines.push(buf.slice(5).trimStart())
  flushEvent()
}

export const geminiProvider: ChatProvider = {
  id: 'gemini',

  async listModels(config) {
    const out: { id: string; name: string }[] = []
    let pageToken = ''
    do {
      const url = `${apiBase(config)}/v1beta/models?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
      const res = await net.fetch(url, { headers: headers(config) })
      if (!res.ok) throw new Error(await readError(res))
      const j = (await res.json()) as {
        models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[]
        nextPageToken?: string
      }
      for (const m of j.models ?? []) {
        if (!m.supportedGenerationMethods?.includes('generateContent')) continue
        const id = m.name.replace(/^models\//, '')
        out.push({ id, name: m.displayName || id })
      }
      pageToken = j.nextPageToken ?? ''
    } while (pageToken)
    return out
  },

  async streamChat(req: ChatRequest, emit: EmitFn, signal: AbortSignal) {
    const { requestId, provider, params } = req
    const contents = req.history.map((h) => ({ role: h.role, parts: [{ text: h.text }] }))
    const url = `${apiBase(provider)}/v1beta/models/${encodeURIComponent(params.model)}:streamGenerateContent?alt=sse`

    const res = await net.fetch(url, {
      method: 'POST',
      headers: headers(provider),
      body: JSON.stringify(buildBody(params, req.systemInstruction, contents)),
      signal
    })
    if (!res.ok || !res.body) throw new Error(await readError(res))

    let usage: Usage | undefined
    let finishReason: string | undefined
    const sources = new Map<string, Source>()
    let gotContent = false

    await readSse(res.body, (data) => {
      let chunk: GeminiChunk
      try {
        chunk = JSON.parse(data)
      } catch {
        return
      }
      if (chunk.error?.message) throw new Error(chunk.error.message)
      if (chunk.promptFeedback?.blockReason) {
        throw new Error(`请求被拦截：${chunk.promptFeedback.blockReason}`)
      }
      const cand = chunk.candidates?.[0]
      for (const part of cand?.content?.parts ?? []) {
        if (!part.text) continue
        gotContent = true
        if (part.thought) emit({ requestId, type: 'delta', thought: part.text })
        else emit({ requestId, type: 'delta', text: part.text })
      }
      for (const g of cand?.groundingMetadata?.groundingChunks ?? []) {
        if (g.web?.uri) sources.set(g.web.uri, { uri: g.web.uri, title: g.web.title || g.web.uri })
      }
      if (cand?.finishReason) finishReason = cand.finishReason
      if (chunk.usageMetadata) {
        const u = chunk.usageMetadata
        usage = {
          promptTokens: u.promptTokenCount,
          outputTokens: u.candidatesTokenCount,
          thoughtsTokens: u.thoughtsTokenCount,
          totalTokens: u.totalTokenCount
        }
      }
    })

    if (!gotContent && finishReason && finishReason !== 'STOP') {
      throw new Error(`模型未返回内容（结束原因：${finishReason}）`)
    }
    emit({ requestId, type: 'done', usage, finishReason, sources: [...sources.values()] })
  },

  async test(config, model) {
    const url = `${apiBase(config)}/v1beta/models/${encodeURIComponent(model)}:generateContent`
    const res = await net.fetch(url, {
      method: 'POST',
      headers: headers(config),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] })
    })
    if (!res.ok) throw new Error(await readError(res))
    const j = (await res.json()) as GeminiChunk
    const text = (j.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('')
    return text.trim() || '(连接成功)'
  }
}
