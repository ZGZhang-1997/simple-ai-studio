import {
  ChatParams,
  Settings,
  Tree,
  UNCATEGORIZED_ID,
  UNCATEGORIZED_NAME,
  type ProviderConfig
} from './types'

/** 标签栏高度（rem），须与 theme.css 中的 --tab-h 一致 */
export const TAB_BAR_REM = 2.6

export const GEMINI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com'

export const defaultGeminiProvider = (): ProviderConfig => ({
  id: 'gemini',
  name: 'Google Gemini',
  apiKey: '',
  baseUrl: GEMINI_DEFAULT_BASE_URL,
  models: [
    { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', enabled: true },
    { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', enabled: true },
    { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite', enabled: true }
  ]
})

export const defaultParams = (): ChatParams => ({
  providerId: 'gemini',
  model: 'gemini-2.5-flash',
  systemPromptId: null,
  temperature: null,
  topP: null,
  topK: null,
  maxOutputTokens: null,
  presencePenalty: null,
  frequencyPenalty: null,
  seed: null,
  thinkingBudget: null,
  thinkingLevel: null,
  includeThoughts: false,
  googleSearch: false,
  urlContext: false,
  stopSequences: []
})

export const defaultSettings = (): Settings => ({
  providers: { gemini: defaultGeminiProvider() },
  proxy: { mode: 'system', url: '' },
  systemPrompts: [],
  defaultParams: defaultParams(),
  appearance: { theme: 'system', fontSize: 14 },
  trash: { retention: '3m' },
  ui: { openTabs: [], activeTab: null, sidebarWidth: 260, collapsedFolders: [] }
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

export function normalizeSettings(saved: unknown): Settings {
  const s = mergeDefaults(defaultSettings(), saved)
  // 每个已保存的服务商也补齐字段
  for (const [id, p] of Object.entries(s.providers)) {
    const base = id === 'gemini' ? defaultGeminiProvider() : { ...defaultGeminiProvider(), id, name: id, models: [] }
    s.providers[id] = mergeDefaults(base, p)
  }
  s.defaultParams = mergeDefaults(defaultParams(), s.defaultParams)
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
