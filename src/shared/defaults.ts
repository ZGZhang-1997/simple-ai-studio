import { defaultProvider, OAUTH_PROVIDERS, PROVIDERS } from './providers'
import {
  ChatParams,
  Settings,
  Tree,
  UNCATEGORIZED_ID,
  UNCATEGORIZED_NAME,
  type ProviderConfig
} from './types'

/** 回复左侧目录的默认宽度与可调范围（px） */
export const TOC_WIDTH = { default: 210, min: 120, max: 480 }
/** 辅助窗口打开时主会话区所占的宽度比例 */
export const AUX_RATIO = { default: 0.6, min: 0.3, max: 0.8 }

/** 标签栏高度（rem），须与 theme.css 中的 --tab-h 一致 */
export const TAB_BAR_REM = 2.5

export const defaultParams = (): ChatParams => ({
  providerId: 'gemini',
  model: PROVIDERS.gemini.models[0].id,
  systemPromptId: null,
  thinkingLevel: null,
  codeExecution: false,
  googleSearch: false,
  urlContext: false,
  deepseekEffort: null,
  webSearch: false,
  readUrl: false,
  claudeEffort: null,
  claudeSearch: false,
  claudeFetch: false,
  claudeCode: false,
  gptEffort: null,
  gptSearch: false,
  gptCode: false,
  openaiEffort: null,
  openaiSearch: false,
  kimiEffort: null,
  kimiSearch: false,
  minimaxEffort: null,
  minimaxSearch: false,
  glmEffort: null,
  glmSearch: false,
  qwenEffort: null,
  qwenSearch: false,
  qwenFetch: false,
  qwenCode: false,
  grokEffort: null,
  grokSearch: false,
  grokXSearch: false,
  grokCode: false,
  customEffort: null
})

/** 新会话参照的最近发送过文字的会话数 */
export const RECENT_SESSIONS = 5
/** recentParams 最多保留的项数（多留一些，删除会话后仍够 RECENT_SESSIONS 个） */
export const RECENT_PARAMS_KEEP = 20

/**
 * 新会话的初始参数：最近 RECENT_SESSIONS 个发送过文字的会话（exists 判断会话是否还在）中
 * 用得最多的一套模型和设置，一样多时取最近用过的；还没有记录时沿用上一次关闭的会话页面。
 * 使用的厂商已被删除的不算。指定了默认提示词时用默认提示词。
 */
export function newSessionParams(s: Settings, exists: (id: string) => boolean = () => true): ChatParams {
  const usable = (p: ChatParams): boolean => !!s.providers[p.providerId]
  const { providerId, model } = defaultParams()
  let base = usable(s.lastParams) ? s.lastParams : { ...s.lastParams, providerId, model }
  const counts = new Map<string, { n: number; params: ChatParams }>()
  // 从最近的开始数，Map 按首次出现排序，所以数量相同时先出现（最近用过）的胜出
  for (const r of s.recentParams.filter((r) => exists(r.sessionId) && usable(r.params)).slice(0, RECENT_SESSIONS)) {
    const params = normalizeParams(r.params)
    const key = JSON.stringify(params)
    const c = counts.get(key)
    if (c) c.n++
    else counts.set(key, { n: 1, params })
  }
  let best = 0
  for (const c of counts.values()) {
    if (c.n > best) {
      best = c.n
      base = c.params
    }
  }
  const promptId = s.defaultPromptId ?? base.systemPromptId
  return { ...base, systemPromptId: s.systemPrompts.some((p) => p.id === promptId) ? promptId : null }
}

/** 生成会话名的默认系统提示词 */
export const DEFAULT_TITLE_PROMPT =
  '你是会话命名助手。用户会给出一段对话中依次提出的问题，请为这段对话起一个简洁、准确的标题，' +
  '使用提问所用的语言，不超过 20 个字。只输出标题本身，不要加引号、书名号、句末标点或任何解释。'

export const defaultSettings = (): Settings => ({
  providers: Object.fromEntries(
    [...Object.keys(PROVIDERS), ...Object.keys(OAUTH_PROVIDERS)].map((id) => [id, defaultProvider(id)])
  ),
  proxy: { mode: 'system', url: '' },
  systemPrompts: [],
  lastParams: defaultParams(),
  recentParams: [],
  defaultPromptId: null,
  appearance: { theme: 'system', fontSize: 14 },
  titleGen: { providerId: '', model: '', prompt: DEFAULT_TITLE_PROMPT },
  trash: { retention: '3m' },
  ui: {
    openTabs: [],
    activeTab: null,
    sidebarWidth: 260,
    sidebarCollapsed: false,
    tocWidth: TOC_WIDTH.default,
    collapsedFolders: [],
    recentSessions: [],
    recentCollapsed: false,
    fileDialogDir: '',
    seenUpdate: ''
  }
})

export const defaultTree = (): Tree => ({
  folders: [{ id: UNCATEGORIZED_ID, name: UNCATEGORIZED_NAME, parentId: null, createdAt: 0 }],
  sessions: [],
  trash: []
})

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * 以 defaults 为骨架合并已保存的数据：新版本新增的字段自动补齐默认值，
 * 旧数据中已有的值保持不变。数组与基本类型直接取已保存的值。
 */
export function mergeDefaults<T>(defaults: T, saved: unknown): T {
  if (saved === undefined || saved === null) return defaults
  if (isPlainObject(defaults) && isPlainObject(saved)) {
    const out: Record<string, unknown> = { ...saved }
    for (const [k, dv] of Object.entries(defaults)) {
      out[k] = mergeDefaults(dv, saved[k])
    }
    return out as T
  }
  if (Array.isArray(defaults)) return (Array.isArray(saved) ? saved : defaults) as T
  if (typeof defaults !== typeof saved && defaults !== null) return defaults
  return saved as T
}

/** 补齐缺少的字段，并去掉旧版本的参数（Temperature 等） */
export function normalizeParams(saved: unknown): ChatParams {
  const p = mergeDefaults(defaultParams(), saved)
  const keys = Object.keys(defaultParams()) as (keyof ChatParams)[]
  return Object.fromEntries(keys.map((k) => [k, p[k]])) as unknown as ChatParams
}

/**
 * 旧版本的新会话默认值改为 lastParams 和 defaultPromptId。导入旧备份时也会经过这里。
 *  - 0.4.0 及更早：defaultParams（模型、系统提示词和调用参数）
 *  - 0.5.0：newSession（模型、系统提示词），调用参数在各厂商的 params 中
 * 1.23.1 及更早的 diagrams（PlantUML 服务器）不再使用，去掉。
 */
function upgradeSettings(saved: unknown): unknown {
  if (!isPlainObject(saved)) return saved
  const { defaultParams: v4, newSession: v5, diagrams: _diagrams, ...rest } = saved
  const old = isPlainObject(v5) ? v5 : v4
  if (rest.lastParams || !isPlainObject(old)) return rest
  const { systemPromptId, ...model } = old
  const gemini = isPlainObject(rest.providers) ? rest.providers.gemini : null
  const params = isPlainObject(gemini) && isPlainObject(gemini.params) ? gemini.params : {}
  return { ...rest, lastParams: { ...params, ...model }, defaultPromptId: systemPromptId }
}

export function normalizeSettings(saved: unknown): Settings {
  const s = mergeDefaults(defaultSettings(), upgradeSettings(saved))
  s.lastParams = normalizeParams(s.lastParams)
  // 生成会话名的提示词留空时恢复为默认
  if (!s.titleGen.prompt.trim()) s.titleGen.prompt = DEFAULT_TITLE_PROMPT
  s.recentParams = s.recentParams
    .filter((r) => isPlainObject(r) && typeof r.sessionId === 'string')
    .map((r) => ({ sessionId: r.sessionId, params: normalizeParams(r.params) }))
  for (const [id, p] of Object.entries(s.providers)) {
    // 每个已保存的厂商也补齐字段，并去掉 0.5.0 的 params
    const { params: _params, ...config } = mergeDefaults(defaultProvider(id), p) as ProviderConfig & { params?: unknown }
    // 名称以程序中的为准（旧版本保存的可能是改名前的）
    s.providers[id] = { ...config, name: (PROVIDERS[id] ?? OAUTH_PROVIDERS[id])?.name ?? config.name }
  }
  return s
}

export function normalizeTree(saved: unknown): Tree {
  const t = mergeDefaults(defaultTree(), saved)
  if (!t.folders.some((f) => f.id === UNCATEGORIZED_ID)) {
    t.folders.unshift(defaultTree().folders[0])
  }
  const folderIds = new Set(t.folders.map((f) => f.id))
  // 父文件夹丢失的文件夹挂到根层级；文件夹丢失的会话归入未分类
  for (const f of t.folders) if (f.parentId && !folderIds.has(f.parentId)) f.parentId = null
  for (const s of t.sessions) if (!folderIds.has(s.folderId)) s.folderId = UNCATEGORIZED_ID
  return t
}
