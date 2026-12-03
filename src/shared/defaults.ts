import { defaultModelParams, defaultProvider, PROVIDERS } from './providers'
import { ChatParams, Settings, Tree, UNCATEGORIZED_ID, UNCATEGORIZED_NAME } from './types'

/** 标签栏高度（rem），须与 theme.css 中的 --tab-h 一致 */
export const TAB_BAR_REM = 2.6

export const defaultParams = (): ChatParams => ({
  providerId: 'gemini',
  model: PROVIDERS.gemini.models[0].id,
  systemPromptId: null,
  ...defaultModelParams('gemini')
})

/** 新会话的初始参数 */
export const newSessionParams = (s: Settings): ChatParams => ({
  ...(s.providers[s.newSession.providerId]?.params ?? defaultModelParams(s.newSession.providerId)),
  ...s.newSession
})

export const defaultSettings = (): Settings => ({
  providers: Object.fromEntries(Object.keys(PROVIDERS).map((id) => [id, defaultProvider(id)])),
  proxy: { mode: 'system', url: '' },
  systemPrompts: [],
  newSession: { providerId: 'gemini', model: PROVIDERS.gemini.models[0].id, systemPromptId: null },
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

/**
 * 0.4.0 及更早版本只有一份 defaultParams（模型、系统提示词和调用参数，均用于 Gemini）：
 * 拆分为 newSession 和 Gemini 的 params。导入旧备份时也会经过这里。
 */
function upgradeDefaultParams(saved: unknown): unknown {
  if (!isPlainObject(saved) || !isPlainObject(saved.defaultParams)) return saved
  const { defaultParams: old, ...rest } = saved
  if (rest.newSession) return rest
  const { providerId, model, systemPromptId, ...params } = old as Record<string, unknown>
  const providers = isPlainObject(rest.providers) ? rest.providers : {}
  const gemini = isPlainObject(providers.gemini) ? providers.gemini : {}
  return {
    ...rest,
    newSession: { providerId, model, systemPromptId },
    providers: { ...providers, gemini: { ...gemini, params } }
  }
}

export function normalizeSettings(saved: unknown): Settings {
  const s = mergeDefaults(defaultSettings(), upgradeDefaultParams(saved))
  // 每个已保存的厂商也补齐字段
  for (const [id, p] of Object.entries(s.providers)) s.providers[id] = mergeDefaults(defaultProvider(id), p)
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
