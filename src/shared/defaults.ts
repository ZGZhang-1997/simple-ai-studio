import { defaultProvider, PROVIDERS } from './providers'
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

export const defaultParams = (): ChatParams => ({
  providerId: 'gemini',
  model: PROVIDERS.gemini.models[0].id,
  systemPromptId: null,
  thinkingLevel: null,
  codeExecution: false,
  googleSearch: false,
  urlContext: false,
  webSearch: false,
  readUrl: false
})

/** 新会话的初始参数：沿用上一次关闭的会话页面，指定了默认提示词时用默认提示词 */
export const newSessionParams = (s: Settings): ChatParams => ({
  ...s.lastParams,
  systemPromptId: s.defaultPromptId ?? s.lastParams.systemPromptId
})

export const DEFAULT_PLANTUML_SERVER = 'https://www.plantuml.com/plantuml'

export const defaultSettings = (): Settings => ({
  providers: Object.fromEntries(Object.keys(PROVIDERS).map((id) => [id, defaultProvider(id)])),
  proxy: { mode: 'system', url: '' },
  systemPrompts: [],
  lastParams: defaultParams(),
  defaultPromptId: null,
  appearance: { theme: 'system', fontSize: 14 },
  diagrams: { plantumlOnline: true, plantumlServer: DEFAULT_PLANTUML_SERVER },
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
 */
function upgradeSettings(saved: unknown): unknown {
  if (!isPlainObject(saved)) return saved
  const { defaultParams: v4, newSession: v5, ...rest } = saved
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
  for (const [id, p] of Object.entries(s.providers)) {
    // 每个已保存的厂商也补齐字段，并去掉 0.5.0 的 params
    const { params: _params, ...config } = mergeDefaults(defaultProvider(id), p) as ProviderConfig & { params?: unknown }
    s.providers[id] = config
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
