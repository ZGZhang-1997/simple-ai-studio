import { net } from 'electron'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { fileSupported } from '@shared/attachments'
import { PROVIDERS } from '@shared/providers'
import type { Attachment, ChatHistoryItem, ChatRequest, ProviderConfig, Source, Usage } from '@shared/types'
import { sessionFilesDir } from '../files'
import { prepareSegments } from './attachments'
import { readError, readSse } from './http'
import type { ChatProvider, EmitFn } from './types'

function apiBase(config: ProviderConfig): string {
  return (config.baseUrl.trim() || PROVIDERS.deepseek.baseUrl).replace(/\/+$/, '')
}

function headers(config: ProviderConfig): Record<string, string> {
  if (!config.apiKey.trim()) throw new Error('尚未配置 DeepSeek API Key，请在 设置 → 模型api配置 中填写')
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` }
}

/** 上传到 DeepSeek 的文件保留 30 天（接口允许 1 小时到 30 天；不设置则永久保存在其服务器上） */
const FILE_TTL_SECONDS = 30 * 24 * 3600
/** 离过期不到这么久的文件视为已过期，避免发送途中过期 */
const EXPIRY_MARGIN_MS = 10 * 60 * 1000
/** 向服务器确认过仍存在的文件，这段时间内不再确认 */
const VERIFY_TTL_MS = 10 * 60 * 1000

/** 上传过的文件：文件 ID 及过期时间（毫秒；旧记录只有 ID，视为永久） */
interface CacheEntry {
  id: string
  expiresAt?: number
}

/** 向服务器确认过的文件：仍存在（记确认时间）或已不存在（gone） */
const verified = new Map<string, number>()
const gone = new Set<string>()

/** 文件不存在（已过期或已删除）时接口返回的错误 */
const FILE_MISSING_RE = /does not exist|not found|expired/i

/** 需上传到文件接口的文件（图片以内嵌数据发送，不上传） */
const needsUpload = (att: Attachment): boolean => fileSupported('deepseek', att) && att.kind !== 'image'

function cachePath(sessionId: string): string {
  return join(sessionFilesDir(sessionId), '.deepseek-files.json')
}

async function readCache(sessionId: string): Promise<Record<string, CacheEntry>> {
  let raw: Record<string, string | CacheEntry> = {}
  try {
    raw = JSON.parse(await fs.readFile(cachePath(sessionId), 'utf8'))
  } catch {
    // 尚未上传过
  }
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === 'string' ? { id: v } : v]))
}

/** 上传记录按接口地址和 API Key 区分 */
function cacheKey(provider: ProviderConfig, att: Attachment): string {
  const account = createHash('sha256')
    .update(`${apiBase(provider)}\n${provider.apiKey.trim()}`)
    .digest('hex')
    .slice(0, 16)
  return `${account}:${att.id}`
}

/** 上传的文件是否已过期或已不在服务器上（确认失败时按仍可用处理） */
async function isExpired(provider: ProviderConfig, entry: CacheEntry): Promise<boolean> {
  if (entry.expiresAt && entry.expiresAt - EXPIRY_MARGIN_MS <= Date.now()) return true
  if (gone.has(entry.id)) return true
  if (Date.now() - (verified.get(entry.id) ?? 0) < VERIFY_TTL_MS) return false
  try {
    const res = await net.fetch(`${apiBase(provider)}/files/${encodeURIComponent(entry.id)}`, {
      headers: { Authorization: headers(provider).Authorization },
      signal: AbortSignal.timeout(8000)
    })
    // 已删除或已过期的文件返回 400「file_id does not exist ...」
    if (res.status === 404 || res.status === 410 || (res.status === 400 && FILE_MISSING_RE.test(await readError(res)))) {
      gone.add(entry.id)
      return true
    }
    if (!res.ok) return false
    const j = (await res.json()) as { expires_at?: number | null }
    if (j.expires_at && j.expires_at * 1000 - EXPIRY_MARGIN_MS <= Date.now()) return true
    verified.set(entry.id, Date.now())
    return false
  } catch {
    return false
  }
}

/** 之前上传过、现已过期的文件（从未用当前账号上传过的不算，发送时直接上传） */
export async function expiredDeepSeekFiles(
  sessionId: string,
  provider: ProviderConfig,
  files: Attachment[]
): Promise<Attachment[]> {
  const cache = await readCache(sessionId)
  const out: Attachment[] = []
  await Promise.all(
    files.filter(needsUpload).map(async (att) => {
      const entry = cache[cacheKey(provider, att)]
      if (entry && (await isExpired(provider, entry))) out.push(att)
    })
  )
  return files.filter((f) => out.includes(f))
}

/**
 * 文本文件和 PDF、Word、PowerPoint 需先上传到 DeepSeek 的文件接口，提问中引用返回的 file_id。
 * 上传过的文件记在会话文件夹的 .deepseek-files.json 中，之后的轮次不再重复上传；已过期的重新上传。
 */
async function uploadFile(req: ChatRequest, att: Attachment, data: Buffer, signal: AbortSignal): Promise<string> {
  const { provider } = req
  const cache = await readCache(req.sessionId)
  const key = cacheKey(provider, att)
  const old = cache[key]
  if (old && !(await isExpired(provider, old))) return old.id
  const form = new FormData()
  // purpose 须在 file 之前：文本文件不需解析，文档只提取文字
  form.append('purpose', att.kind === 'text' ? 'user_data' : 'text_recognition')
  form.append('expires_after[anchor]', 'created_at')
  form.append('expires_after[seconds]', String(FILE_TTL_SECONDS))
  form.append('file', new Blob([new Uint8Array(data)], { type: att.mimeType }), att.name)
  const res = await net.fetch(`${apiBase(provider)}/files`, {
    method: 'POST',
    headers: { Authorization: headers(provider).Authorization },
    body: form,
    signal
  })
  if (!res.ok) throw new Error(`上传文件「${att.name}」失败：${await readError(res)}`)
  const j = (await res.json()) as { id?: string; expires_at?: number | null }
  if (!j.id) throw new Error(`上传文件「${att.name}」失败：没有返回文件 ID`)
  if (old) {
    // 服务器上的旧副本（多半已过期）不再使用，顺手删除；失败不影响发送
    gone.delete(old.id)
    verified.delete(old.id)
    void net
      .fetch(`${apiBase(provider)}/files/${encodeURIComponent(old.id)}`, {
        method: 'DELETE',
        headers: { Authorization: headers(provider).Authorization }
      })
      .catch(() => undefined)
  }
  verified.set(j.id, Date.now())
  // 重新读取，避免覆盖同时写入的其他记录
  const latest = await readCache(req.sessionId)
  latest[key] = { id: j.id, expiresAt: j.expires_at ? j.expires_at * 1000 : Date.now() + FILE_TTL_SECONDS * 1000 }
  await fs.writeFile(cachePath(req.sessionId), JSON.stringify(latest, null, 2))
  return j.id
}

/** 提问的内容：有文件时为分段的数组，否则为文字 */
async function userContent(req: ChatRequest, h: ChatHistoryItem, signal: AbortSignal): Promise<unknown> {
  if (!h.files?.length) return h.text
  const segments = await prepareSegments(req.sessionId, 'deepseek', h)
  // 文件都不支持或已丢失时只有文字
  if (segments.every((s) => s.type === 'text')) return segments.map((s) => s.text).join('\n\n')
  const parts: unknown[] = []
  for (const s of segments) {
    if (s.type === 'text') parts.push({ type: 'text', text: s.text })
    else if (s.att.kind === 'image') {
      parts.push({ type: 'image_url', image_url: { url: `data:${s.att.mimeType};base64,${s.data.toString('base64')}` } })
    } else {
      parts.push({ type: 'file', file_id: await uploadFile(req, s.att, s.data, signal) })
    }
  }
  return parts
}

async function buildBody(req: ChatRequest, signal: AbortSignal): Promise<Record<string, unknown>> {
  const { params } = req
  // 多轮对话不需要回传 reasoning_content，但需原样回传 server_tool_calls 才能保留读过的网页
  const messages: Record<string, unknown>[] = []
  for (const h of req.history) {
    messages.push(
      h.role === 'model'
        ? { role: 'assistant', content: h.text, ...(h.toolCalls ? { server_tool_calls: h.toolCalls } : {}) }
        : { role: 'user', content: await userContent(req, h, signal) }
    )
  }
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
      body: JSON.stringify(await buildBody(req, signal)),
      signal
    })
    if (!res.ok || !res.body) {
      const msg = await readError(res)
      // 发送前的检查之后文件才失效：记下这些文件，重新生成时按过期处理并提示重传
      const missing = /file_ids? do(?:es)? not exist/i.test(msg) ? (msg.match(/file-[\w-]+/g) ?? []) : []
      if (missing.length) {
        for (const id of missing) gone.add(id)
        throw new Error('对话中的文件在 DeepSeek 服务器上已不存在（已过期或被删除）。点「重新生成」可按提示重传。')
      }
      throw new Error(msg)
    }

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
