import { net } from 'electron'
import { effectiveThinkingLevel, PROVIDERS, thinkingSpec } from '@shared/providers'
import type { ChatParams, ChatRequest, ProviderConfig, Source, Usage } from '@shared/types'
import { prepareSegments } from './attachments'
import { readError, readSse } from './http'
import type { ChatProvider, EmitFn } from './types'

function apiBase(config: ProviderConfig): string {
  return (config.baseUrl.trim() || PROVIDERS.gemini.baseUrl).replace(/\/+$/, '')
}

function headers(config: ProviderConfig): Record<string, string> {
  if (!config.apiKey.trim()) throw new Error('尚未配置 Gemini API Key，请在 设置 → 模型api配置 中填写')
  return { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey.trim() }
}

function buildBody(
  params: ChatParams,
  systemInstruction: string | null,
  contents: unknown[],
  includeThoughts: boolean
): Record<string, unknown> {
  const tools: unknown[] = []
  if (params.codeExecution) tools.push({ codeExecution: {} })
  if (params.googleSearch) tools.push({ googleSearch: {} })
  if (params.urlContext) tools.push({ urlContext: {} })

  const body: Record<string, unknown> = { contents }
  if (systemInstruction?.trim()) body.systemInstruction = { parts: [{ text: systemInstruction }] }
  const thinkingConfig: Record<string, unknown> = {}
  const thinkingLevel = effectiveThinkingLevel(params)?.toUpperCase()
  if (thinkingLevel) thinkingConfig.thinkingLevel = thinkingLevel
  // 思考模型默认不返回思考内容，需要明确要求
  if (includeThoughts) thinkingConfig.includeThoughts = true
  if (Object.keys(thinkingConfig).length) body.generationConfig = { thinkingConfig }
  if (tools.length) body.tools = tools
  return body
}

/** 代码块；内容中含有连续反引号时使用更长的围栏 */
function fence(lang: string, content: string): string {
  const longest = Math.max(2, ...(content.match(/`+/g) ?? []).map((s) => s.length))
  const mark = '`'.repeat(longest + 1)
  return `\n\n${mark}${lang}\n${content.replace(/\n$/, '')}\n${mark}\n\n`
}

const CODE_OUTCOMES: Record<string, string> = {
  OUTCOME_FAILED: '代码执行失败',
  OUTCOME_DEADLINE_EXCEEDED: '代码执行超时'
}

/** 回复片段对应的文字：正文，或代码执行的代码与输出 */
function partText(part: GeminiPart): string {
  if (part.executableCode?.code) return fence('python', part.executableCode.code)
  const result = part.codeExecutionResult
  if (result) {
    const title = CODE_OUTCOMES[result.outcome ?? ''] ?? '执行结果'
    return `\n\n${title}${result.output ? `：${fence('text', result.output)}` : '：无输出\n\n'}`
  }
  return part.text ?? ''
}

interface GeminiPart {
  text?: string
  thought?: boolean
  executableCode?: { code?: string }
  codeExecutionResult?: { outcome?: string; output?: string }
  inlineData?: { mimeType?: string; data?: string }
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
    const contents = await Promise.all(
      req.history.map(async (h) => {
        if (h.role !== 'user' || !h.files?.length) return { role: h.role, parts: [{ text: h.text }] }
        // 文件按顺序以内嵌数据发送，提问文字在最后
        const segments = await prepareSegments(req.sessionId, 'gemini', h)
        const parts: unknown[] = segments.map((s) =>
          s.type === 'text'
            ? { text: s.text }
            : { inlineData: { mimeType: s.att.mimeType, data: s.data.toString('base64') } }
        )
        if (!parts.length) parts.push({ text: '' })
        return { role: 'user', parts }
      })
    )
    const url = `${apiBase(provider)}/v1beta/models/${encodeURIComponent(params.model)}:streamGenerateContent?alt=sse`

    const post = (includeThoughts: boolean): Promise<Response> =>
      net.fetch(url, {
        method: 'POST',
        headers: headers(provider),
        body: JSON.stringify(buildBody(params, req.systemInstruction, contents, includeThoughts)),
        signal
      })
    const thinking = thinkingSpec('gemini', params.model) !== null
    let res = await post(thinking)
    if (thinking && res.status === 400) {
      // 表中没有的模型可能不支持思考：不要求思考内容再试一次
      const error = await readError(res)
      if (!/think|thought/i.test(error)) throw new Error(error)
      res = await post(false)
    }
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
        const { mimeType, data } = part.inlineData ?? {}
        if (data && mimeType?.startsWith('image/') && !part.thought) {
          gotContent = true
          emit({ requestId, type: 'delta', image: { mimeType, data } })
          continue
        }
        const text = partText(part)
        if (!text) continue
        gotContent = true
        if (part.thought) emit({ requestId, type: 'delta', thought: text })
        else emit({ requestId, type: 'delta', text })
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
