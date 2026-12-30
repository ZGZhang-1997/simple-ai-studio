/**
 * 从其他程序导入会话：
 *
 *  - Google AI Studio：「Copy as markdown」复制的会话
 *
 *      # 会话标题
 *      ---
 *      ## You
 *      提问
 *      ---
 *      ## AI Studio
 *      回答（其中也可能有 --- 分隔线和 ### 标题）
 *
 *    复制的内容只有提问和回答，没有思考过程、所用模型、时间和联网搜索的来源。
 *
 *  - Cherry Studio：右键会话「导出 → 导出为 Markdown」得到的 .md 文件，格式同上，
 *    提问的标题为「## 🧑‍💻 User」，回答的标题为「## 🤖 助手名或模型名」；
 *    「导出为 Markdown（包含思考）」时回答开头有 <details> 包着的思考过程。
 *
 *  - DeepSeek 网页版：「系统设置 → 数据管理 → 导出所有历史对话」得到的 .zip 文件，
 *    其中 chat_sessions/<id>.json 各是一个会话（较早的导出为一个 conversations.json）。
 *    消息按 parent_id 连成树（编辑提问、重新生成会产生分支），导入当前显示的那一支。
 *
 *  - Chatbox：「设置 → 数据与备份 → 导出数据」得到的 .zip 文件（当前格式 V3），
 *    其中 sessions/<id>.jsonl 各是一个会话，每行一条记录：session（会话）、thread（话题）、message（消息）。
 *    消息也连成树，activeChildId 为当前显示的分支。一个会话可以有几个话题，上下文互不相通，各导入为一个会话。
 */
import type { Source } from './types'

export interface ImportedTurn {
  user: string
  /** 为空表示这次提问没有回答 */
  model: string
  thoughts?: string
  sources?: Source[]
  /** 提问的时间（毫秒）；没有时用导入的时间 */
  at?: number
  /** 回答没有完成（生成中被停止） */
  incomplete?: boolean
  /** 没有回答的内容时，请求失败的原因 */
  error?: string
}

export interface ImportedChat {
  title: string
  turns: ImportedTurn[]
}

export type ImportSource = 'aistudio' | 'deepseek' | 'cherry' | 'chatbox'

/** 从 .zip 文件导入的来源 */
export type ZipSource = 'deepseek' | 'chatbox'

const ZIP_SESSIONS: Record<ZipSource, RegExp> = {
  deepseek: /(^|[\\/])(chat_sessions[\\/][^\\/]+|conversations)\.json$/i,
  chatbox: /(^|[\\/])sessions[\\/][^\\/]+\.jsonl$/i
}

/** .zip 中的一个文件是不是会话文件 */
export const isZipSession = (source: ZipSource, path: string): boolean => ZIP_SESSIONS[source].test(path)

/** 导入的回答显示的模型名（导出的内容中没有或不统一） */
export const IMPORT_MODEL_LABEL: Record<ImportSource, string> = {
  aistudio: 'Google AI Studio',
  deepseek: 'DeepSeek',
  cherry: 'Cherry Studio',
  chatbox: 'Chatbox'
}

// ---------- Markdown（Google AI Studio、Cherry Studio） ----------

const RULE = /^\s{0,3}(?:-\s*){3,}$/
const FENCE = /^\s{0,3}(`{3,}|~{3,})/

/** 去掉首尾的空行，以及结尾的分隔线（各段之间的 ---） */
function trimSection(lines: string[]): string {
  let a = 0
  let b = lines.length
  const blank = (i: number): boolean => !lines[i].trim()
  for (;;) {
    while (a < b && blank(a)) a++
    while (b > a && blank(b - 1)) b--
    if (b > a && RULE.test(lines[b - 1])) b--
    else break
  }
  return lines.slice(a, b).join('\n')
}

/** 第一行非空的提问的前 30 个字，作为没有标题时的会话名 */
function titleFromTurns(turns: ImportedTurn[]): string {
  const first =
    turns
      .find((t) => t.user)
      ?.user.split('\n')
      .find((l) => l.trim()) ?? ''
  return first.trim().slice(0, 30)
}

/**
 * 按「## 提问者」「## 回答者」标题分段。标题须在分隔线之后（第一段之前可以只有「# 会话标题」），
 * 代码块中的、回答中的普通小标题不算分段。无法识别时返回 null
 */
function parseRoleMarkdown(
  markdown: string,
  userHead: RegExp,
  modelHead: RegExp,
  splitModel: (text: string) => { text: string; thoughts?: string } = (text) => ({ text })
): ImportedChat | null {
  const lines = markdown.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')
  const heads: { line: number; role: 'user' | 'model' }[] = []
  let fence: string | null = null
  let prev = '' // 上一个非空行
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const f = FENCE.exec(line)
    if (f) {
      // 代码块中的「## You」等不是分段
      if (!fence) fence = f[1]
      else if (f[1][0] === fence[0] && f[1].length >= fence.length && !line.trim().slice(f[1].length).trim())
        fence = null
    } else if (!fence) {
      const role = userHead.test(line) ? 'user' : modelHead.test(line) ? 'model' : null
      // 各段之前是分隔线；第一段之前也可能只有标题
      if (role && (RULE.test(prev) || heads.length === 0)) heads.push({ line: i, role })
    }
    if (line.trim()) prev = line
  }
  if (!heads.length) return null

  // 标题：第一段之前的「# 标题」
  let title = ''
  for (const line of lines.slice(0, heads[0].line)) {
    const m = /^#\s+(.+?)\s*#*\s*$/.exec(line)
    if (m) {
      title = m[1].trim()
      break
    }
  }

  const join = (a: string | undefined, b: string | undefined): string => [a, b].filter(Boolean).join('\n\n')
  const turns: ImportedTurn[] = []
  heads.forEach((h, k) => {
    const text = trimSection(lines.slice(h.line + 1, k + 1 < heads.length ? heads[k + 1].line : lines.length))
    const last = turns[turns.length - 1]
    if (h.role === 'user') {
      // 连续的提问（中间没有回答）合并为一次提问
      if (last && !last.model && !last.thoughts) last.user = join(last.user, text)
      else turns.push({ user: text, model: '' })
      return
    }
    const reply = splitModel(text)
    const turn = last ?? turns[turns.push({ user: '', model: '' }) - 1]
    // 连续的回答（如同时问了几个模型）合并
    turn.model = join(turn.model, reply.text)
    if (reply.thoughts) turn.thoughts = join(turn.thoughts, reply.thoughts)
  })
  const kept = turns.filter((t) => t.user || t.model || t.thoughts)
  if (!kept.length) return null
  // 没有「# 标题」时 title 为空，由调用者决定会话名
  return { title, turns: kept }
}

/** Google AI Studio「Copy as markdown」复制的内容；无法识别（没有「## You」或「## AI Studio」）时返回 null */
export function parseAiStudioMarkdown(markdown: string): ImportedChat | null {
  const chat = parseRoleMarkdown(
    markdown,
    /^##\s+(?:You|User|用户|你)\s*$/i,
    /^##\s+(?:AI Studio|Model|Gemini|模型)\s*$/i
  )
  return chat && { ...chat, title: chat.title || titleFromTurns(chat.turns) || '导入的会话' }
}

const decodeHtml = (s: string): string =>
  s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')

/** 「导出为 Markdown（包含思考）」时回答开头的思考过程 */
const CHERRY_THINKING =
  /^(?:<div\b[^>]*>\s*)?<details\b[^>]*>\s*<summary\b[^>]*>[\s\S]*?<\/summary>([\s\S]*?)<\/details>(?:\s*<\/div>)?\s*/i

/**
 * Cherry Studio 导出的 .md 文件；name 为文件名，文件中没有「# 标题」时用作会话名。
 * 无法识别（没有「## 🧑‍💻 …」或「## 🤖 …」）时返回 null
 */
export function parseCherryMarkdown(markdown: string, name = ''): ImportedChat | null {
  const chat = parseRoleMarkdown(markdown, /^##\s*\u{1F9D1}‍?\u{1F4BB}/u, /^##\s*\u{1F916}/u, (text) => {
    const m = CHERRY_THINKING.exec(text)
    if (!m) return { text }
    const thoughts = decodeHtml(m[1])
      .split('\n')
      .map((l) => l.trim())
      .join('\n')
      .trim()
    return { text: text.slice(m[0].length).trim(), thoughts: thoughts || undefined }
  })
  if (!chat) return null
  // Cherry Studio 导出的文件名就是会话名
  const fileTitle = name.replace(/\.(md|markdown)$/i, '').trim()
  return { ...chat, title: chat.title || fileTitle || titleFromTurns(chat.turns) || '导入的会话' }
}

// ---------- DeepSeek 网页版 ----------

interface DsFragment {
  type?: string
  content?: string
  results?: { url?: string; title?: string }[]
}

/** 统一后的一条消息 */
interface DsMessage {
  role: 'user' | 'model'
  finished: boolean
  at?: number
  fragments: DsFragment[]
}

const time = (v: unknown): number | undefined => {
  const t = typeof v === 'string' ? Date.parse(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(t) ? t : undefined
}

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

function toMessage(m: Record<string, unknown> | undefined): DsMessage | null {
  if (!m || typeof m !== 'object') return null
  const fragments = asArray<DsFragment>(m.fragments).filter((f) => f && typeof f === 'object')
  const role = String(m.role ?? '').toUpperCase()
  const isUser = role ? role === 'USER' : fragments.some((f) => f.type === 'REQUEST')
  const status = String(m.status ?? 'FINISHED').toUpperCase()
  return { role: isUser ? 'user' : 'model', finished: status === 'FINISHED', at: time(m.inserted_at), fragments }
}

function messagesToTurns(messages: DsMessage[]): ImportedTurn[] {
  const turns: ImportedTurn[] = []
  const text = (m: DsMessage, ...types: string[]): string =>
    m.fragments
      .filter((f) => types.includes(f.type ?? '') && typeof f.content === 'string')
      .map((f) => f.content!.trim())
      .filter(Boolean)
      .join('\n\n')
  for (const m of messages) {
    if (m.role === 'user') {
      turns.push({ user: text(m, 'REQUEST'), model: '', at: m.at })
      continue
    }
    const model = text(m, 'RESPONSE')
    const thoughts = text(m, 'THINK')
    const sources: Source[] = []
    for (const f of m.fragments) {
      for (const r of asArray<{ url?: string; title?: string }>(f.results)) {
        if (typeof r?.url === 'string' && r.url && !sources.some((s) => s.uri === r.url))
          sources.push({ title: (typeof r.title === 'string' && r.title.trim()) || r.url, uri: r.url })
      }
    }
    let turn = turns[turns.length - 1]
    // 回答之前没有提问，或上一轮已有回答
    if (!turn || turn.model || turn.thoughts) turns.push((turn = { user: '', model: '', at: m.at }))
    turn.model = model
    if (thoughts) turn.thoughts = thoughts
    if (sources.length) turn.sources = sources
    if (!m.finished || !model) turn.incomplete = true
  }
  return turns.filter((t) => t.user || t.model || t.thoughts)
}

/** 新版导出：chat_sessions/<id>.json，消息带 id 和 parent_id，current_message_id 为当前显示的最后一条 */
function parseDsSession(s: Record<string, unknown>): (ImportedChat & { updatedAt: number }) | null {
  const raw = asArray<Record<string, unknown>>(s.messages).filter((m) => m && typeof m === 'object')
  if (!raw.length) return null
  const byId = new Map(raw.map((m) => [String(m.id), m]))
  let path: Record<string, unknown>[]
  const hasTree = raw.every((m) => m.id !== undefined && m.id !== null)
  if (hasTree) {
    // 从当前显示的消息沿 parent_id 找回第一条
    const cur = s.current_message_id
    let m = cur !== undefined && cur !== null ? byId.get(String(cur)) : undefined
    m ??= raw[raw.length - 1]
    path = []
    const seen = new Set<string>()
    while (m && !seen.has(String(m.id))) {
      seen.add(String(m.id))
      path.unshift(m)
      m = m.parent_id === null || m.parent_id === undefined ? undefined : byId.get(String(m.parent_id))
    }
  } else path = raw
  const turns = messagesToTurns(path.map(toMessage).filter((m): m is DsMessage => !!m))
  if (!turns.length) return null
  const title = (typeof s.title === 'string' && s.title.trim()) || titleFromTurns(turns) || '导入的会话'
  return { title, turns, updatedAt: time(s.updated_at) ?? time(s.inserted_at) ?? 0 }
}

/** 较早的导出：conversations.json 中的 mapping（root → children），取每层最后一个分支 */
function parseDsConversation(c: Record<string, unknown>): (ImportedChat & { updatedAt: number }) | null {
  const mapping = c.mapping as Record<string, { message?: Record<string, unknown>; children?: unknown }> | undefined
  if (!mapping || typeof mapping !== 'object') return null
  const messages: DsMessage[] = []
  const seen = new Set<string>()
  let id: string | undefined = mapping.root ? 'root' : Object.keys(mapping)[0]
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id)
    const msg = toMessage(mapping[id].message)
    if (msg) messages.push(msg)
    const kids: string[] = asArray<string>(mapping[id].children)
    id = kids.length ? String(kids[kids.length - 1]) : undefined
  }
  const turns = messagesToTurns(messages)
  if (!turns.length) return null
  const title = (typeof c.title === 'string' && c.title.trim()) || titleFromTurns(turns) || '导入的会话'
  return { title, turns, updatedAt: time(c.updated_at) ?? time(c.inserted_at) ?? 0 }
}

/**
 * DeepSeek 导出的 zip 中的 JSON 文件（路径 → 内容）。
 * 返回其中的会话（最近更新的在前）和无法识别的会话数；zip 中没有会话文件时返回 null
 */
export function parseDeepSeekExport(files: Record<string, string>): { chats: ImportedChat[]; failed: number } | null {
  const chats: (ImportedChat & { updatedAt: number })[] = []
  let failed = 0
  let found = false
  const parse = (s: string): unknown => {
    try {
      return JSON.parse(s.replace(/^﻿/, ''))
    } catch {
      return null
    }
  }
  for (const [path, content] of Object.entries(files)) {
    const name = path.replace(/\\/g, '/')
    if (/(^|\/)chat_sessions\/[^/]+\.json$/i.test(name)) {
      found = true
      const s = parse(content)
      const chat = s && typeof s === 'object' ? parseDsSession(s as Record<string, unknown>) : null
      if (chat) chats.push(chat)
      else failed++
    } else if (/(^|\/)conversations\.json$/i.test(name)) {
      const list = parse(content)
      if (!Array.isArray(list)) continue
      found = true
      for (const c of list as Record<string, unknown>[]) {
        const chat = c && typeof c === 'object' ? parseDsConversation(c) : null
        if (chat) chats.push(chat)
        else failed++
      }
    }
  }
  if (!found) return null
  return {
    chats: chats.sort((a, b) => b.updatedAt - a.updatedAt).map(({ title, turns }) => ({ title, turns })),
    failed
  }
}

// ---------- Chatbox ----------

interface CbPart {
  type?: string
  text?: string
  /** 只用于原样发回给厂商的内容，Chatbox 中不显示 */
  protocolOnly?: boolean
  /** 联网搜索（tool-call）的结果 */
  result?: { searchResults?: unknown }
}

interface CbMessage {
  role?: string
  contentParts?: unknown
  /** 较早的消息的思考过程 */
  reasoningContent?: string
  files?: unknown
  timestamp?: number
  generating?: boolean
  error?: string
  /** 压缩上下文时生成的摘要，不是对话 */
  isSummary?: boolean
  /** 分支起点的标记，不是对话 */
  isForkMarker?: boolean
  /** 后台任务完成时由 Chatbox 发出的消息，不是用户的提问 */
  backgroundTask?: unknown
}

interface CbRow {
  threadId?: string
  messageId?: string
  parentMessageId?: string | null
  activeChildId?: string | null
  siblingOrder?: number
  kind?: string
  message?: CbMessage
}

interface CbThread {
  threadId?: string
  /** 当前话题为 -1，历史话题从 0 起，越大越新 */
  threadOrder?: number
  name?: string | null
  rootMessageId?: string | null
}

/** 请求失败的原因：厂商返回的多为 JSON，取其中的说明 */
function cbError(error: string): string {
  try {
    const body = JSON.parse(error) as Record<string, unknown>
    const e = (body.error && typeof body.error === 'object' ? body.error : body) as Record<string, unknown>
    const text = [e.detail, e.message, body.error].find((v) => typeof v === 'string' && v.trim())
    if (text) return String(text).trim()
  } catch {
    // 不是 JSON，原样显示
  }
  return error.trim()
}

/** 一个话题中当前显示的那一支消息，从第一条到最后一条 */
function cbPath(thread: CbThread, rows: CbRow[]): CbMessage[] {
  const byId = new Map(rows.map((r) => [r.messageId, r]))
  const children = new Map<string, CbRow[]>()
  for (const r of rows) {
    if (!r.parentMessageId) continue
    const list = children.get(r.parentMessageId)
    if (list) list.push(r)
    else children.set(r.parentMessageId, [r])
  }
  const path: CbMessage[] = []
  const seen = new Set<CbRow>()
  let row = byId.get(thread.rootMessageId ?? undefined) ?? rows.find((r) => !r.parentMessageId)
  while (row && !seen.has(row)) {
    seen.add(row)
    if (row.message && row.kind !== 'summary') path.push(row.message)
    const kids: CbRow[] = children.get(row.messageId ?? '') ?? []
    const active = row.activeChildId
    // 选中的是还没有消息的新分支时，取最后一个分支
    row =
      kids.find((k) => k.messageId === active) ?? kids.sort((a, b) => (b.siblingOrder ?? 0) - (a.siblingOrder ?? 0))[0]
  }
  return path
}

function cbTurns(messages: CbMessage[]): ImportedTurn[] {
  const join = (a: string | undefined, b: string): string => [a, b].filter(Boolean).join('\n\n')
  const turns: ImportedTurn[] = []
  for (const m of messages) {
    if (m.isSummary || m.isForkMarker || m.backgroundTask || (m.role !== 'user' && m.role !== 'assistant')) continue
    const parts = asArray<CbPart>(m.contentParts).filter((p) => p && typeof p === 'object')
    const text = (type: string): string =>
      parts
        .filter((p) => p.type === type && !p.protocolOnly && typeof p.text === 'string')
        .map((p) => p.text!.trim())
        .filter(Boolean)
        .join('\n\n')
    // 图片和文件不导入；只有图片或文件时写明，否则这一条是空的
    const files = asArray<{ name?: string }>(m.files).map((f) => `（文件：${f?.name || '未命名'}）`)
    const content =
      text('text') || [...parts.filter((p) => p.type === 'image').map(() => '（图片）'), ...files].join('\n')
    const at = time(m.timestamp)
    let turn = turns[turns.length - 1]
    if (m.role === 'user') {
      // 连续的提问（中间没有回答）合并为一次提问
      if (turn && !turn.model && !turn.thoughts && !turn.error) turn.user = join(turn.user, content)
      else turns.push({ user: content, model: '', at })
      continue
    }
    // 连续的回答（没有发新的提问，又生成了一次）合并
    if (!turn) turns.push((turn = { user: '', model: '', at }))
    turn.model = join(turn.model, content)
    const thoughts = text('reasoning') || (m.reasoningContent ?? '').trim()
    if (thoughts) turn.thoughts = join(turn.thoughts, thoughts)
    for (const p of parts) {
      for (const r of asArray<{ title?: string; link?: string }>(p.result?.searchResults)) {
        if (typeof r?.link !== 'string' || !r.link || turn.sources?.some((s) => s.uri === r.link)) continue
        ;(turn.sources ??= []).push({ title: (typeof r.title === 'string' && r.title.trim()) || r.link, uri: r.link })
      }
    }
    if (m.error) turn.error = cbError(m.error)
    turn.incomplete = !content || !!m.error || !!m.generating
  }
  return turns.filter((t) => t.user || t.model || t.thoughts)
}

/** 一个 .jsonl 文件中的会话：当前话题在前，之后是历史话题（新的在前）；内容不完整时抛出错误 */
function parseCbSession(content: string): { chats: ImportedChat[]; order: number } {
  let session: { name?: string; hidden?: boolean } | undefined
  let order = 0
  const threads: CbThread[] = []
  const rows: CbRow[] = []
  for (const line of content.replace(/^\uFEFF/, '').split('\n')) {
    if (!line.trim()) continue
    const r = JSON.parse(line)
    if (r.type === 'session') {
      session = r.session
      order = Number(r.meta?.sortOrder ?? r.meta?.createdAt) || 0
    } else if (r.type === 'thread' && r.thread) threads.push(r.thread)
    else if (r.type === 'message' && r.message) rows.push(r.message)
  }
  if (!session || (rows.length && !threads.length)) throw new Error('会话文件不完整')
  // Chatbox 中不显示的会话
  if (session.hidden) return { chats: [], order }

  const chats: ImportedChat[] = []
  const rank = (t: CbThread): number => (t.threadOrder === -1 ? Infinity : (t.threadOrder ?? 0))
  for (const thread of threads.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(b) - rank(a)))) {
    const turns = cbTurns(
      cbPath(
        thread,
        rows.filter((r) => r.threadId === thread.threadId)
      )
    )
    // 没有对话的话题（新建后没有提问）
    if (!turns.length) continue
    const name = ((thread.threadOrder === -1 && session.name) || thread.name || '').trim()
    // 没有起名的会话
    const title = /^(untitled|未命名)$/i.test(name) ? '' : name
    chats.push({ title: title || titleFromTurns(turns) || '导入的会话', turns })
  }
  return { chats, order }
}

/**
 * Chatbox 导出的 zip 中的会话文件（路径 → 内容）。
 * 返回其中的会话（按 Chatbox 中的顺序）和无法识别的会话数，没有对话的会话不计；zip 中没有会话文件时返回 null
 */
export function parseChatboxExport(files: Record<string, string>): { chats: ImportedChat[]; failed: number } | null {
  const contents = Object.entries(files).filter(([path]) => isZipSession('chatbox', path))
  if (!contents.length) return null
  const sessions: { chats: ImportedChat[]; order: number }[] = []
  let failed = 0
  for (const [, content] of contents) {
    try {
      sessions.push(parseCbSession(content))
    } catch {
      failed++
    }
  }
  return { chats: sessions.sort((a, b) => b.order - a.order).flatMap((s) => s.chats), failed }
}
