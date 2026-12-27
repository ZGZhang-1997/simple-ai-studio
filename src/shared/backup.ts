import { normalizeSettings } from './defaults'
import {
  UNCATEGORIZED_ID,
  type Folder,
  type SessionData,
  type SessionMeta,
  type Settings,
  type Tree,
  type Turn
} from './types'

/** 备份文件的内容；settings 不含 API Key */
export interface BackupFile {
  format: 'simple-ai-studio-backup'
  exportedAt: string
  settings: unknown
  tree: Tree
  sessions: SessionData[]
}

export interface ImportOptions {
  /** 会话采用备份中的分类（与现有的同名文件夹合并），或都归入「未分类」 */
  folders: 'backup' | 'uncategorized'
  /** 与现有会话合并，或替换现有会话（现有的放入回收站） */
  existing: 'merge' | 'replace'
  /** 同时导入备份中的设置 */
  settings: boolean
}

/** 只含所选会话及其各级文件夹的目录；选中全部会话时，没有会话的文件夹也保留 */
export function selectTree(tree: Tree, ids: ReadonlySet<string>): Tree {
  const sessions = tree.sessions.filter((s) => ids.has(s.id))
  if (sessions.length === tree.sessions.length) return { ...tree, trash: [] }
  const byId = new Map(tree.folders.map((f) => [f.id, f]))
  const keep = new Set([UNCATEGORIZED_ID])
  for (const s of sessions) {
    for (let f = byId.get(s.folderId); f && !keep.has(f.id); f = f.parentId ? byId.get(f.parentId) : undefined) {
      keep.add(f.id)
    }
  }
  return { folders: tree.folders.filter((f) => keep.has(f.id)), sessions, trash: [] }
}

/**
 * 把备份中的文件夹和会话加入现有的目录。采用备份中的分类时，从第一级开始，与现有的同名文件夹合并，
 * 其中的子文件夹再按名称逐级合并，没有同名的则新建。
 * 放进原来有内容的文件夹时，与新建、移入的一样排在前面；其他的保持备份中的顺序。
 */
export function addToTree(
  current: Tree,
  backup: Pick<Tree, 'folders' | 'sessions'>,
  mode: ImportOptions['folders'],
  newId: () => string
): Tree {
  const folders: Folder[] = []
  /** 备份中的文件夹 → 现在的文件夹 */
  const target = new Map([[UNCATEGORIZED_ID, UNCATEGORIZED_ID]])
  /** 原来就有内容的文件夹（null 为最外层） */
  const occupied = new Set<string | null>(current.sessions.map((s) => s.folderId))
  for (const f of current.folders) if (f.id !== UNCATEGORIZED_ID) occupied.add(f.parentId)
  const placed = <T extends { order?: number }>(item: T, container: string | null): T =>
    occupied.has(container) || mode === 'uncategorized' ? { ...item, order: undefined } : item

  const walk = (from: string | null, to: string | null): void => {
    for (const f of backup.folders) {
      if (f.parentId !== from || f.id === UNCATEGORIZED_ID) continue
      const same = current.folders.find(
        (x) => x.parentId === to && x.id !== UNCATEGORIZED_ID && x.name.trim() === f.name.trim()
      )
      const id = same?.id ?? newId()
      if (!same) folders.push(placed({ ...f, id, parentId: to }, to))
      target.set(f.id, id)
      walk(f.id, id)
    }
  }
  if (mode === 'backup') walk(null, null)

  const sessions = backup.sessions.map((s): SessionMeta => {
    const folderId = target.get(s.folderId) ?? UNCATEGORIZED_ID
    return placed({ ...s, folderId }, folderId)
  })
  return { ...current, folders: [...current.folders, ...folders], sessions: [...current.sessions, ...sessions] }
}

/** a 含有 b 的全部对话 */
export function coversTurns(a: Turn[], b: Turn[]): boolean {
  const byId = new Map(a.map((t) => [t.id, t]))
  return b.every((t) => {
    const x = byId.get(t.id)
    return x?.user.text === t.user.text && x.model.text === t.model.text
  })
}

/**
 * 导入会话后的设置。whole 为 false 时只补上导入的会话用到、现在没有的系统提示词和自定义厂商；
 * 为 true 时采用备份中的设置，保留 API Key、界面布局，以及现在独有的系统提示词和自定义厂商。
 */
export function importSettings(current: Settings, saved: unknown, imported: SessionData[], whole: boolean): Settings {
  if (!saved) return current
  const from = normalizeSettings(structuredClone(saved))
  const known = new Set(current.systemPrompts.map((p) => p.id))
  if (whole) {
    const providers = { ...current.providers }
    // 只取备份中有的厂商（旧备份没有后来加入的厂商）
    for (const id of Object.keys((saved as Partial<Settings>).providers ?? {})) {
      const p = from.providers[id]
      providers[id] = { ...p, apiKey: p.apiKey || current.providers[id]?.apiKey || '' }
    }
    const inBackup = new Set(from.systemPrompts.map((p) => p.id))
    const systemPrompts = [...from.systemPrompts, ...current.systemPrompts.filter((p) => !inBackup.has(p.id))]
    // 回收站的保存时间不改：改短后可能立即彻底删除其中的内容
    return {
      ...from,
      providers,
      systemPrompts,
      recentParams: current.recentParams,
      trash: current.trash,
      ui: current.ui
    }
  }
  const prompts = new Set(imported.map((s) => s.params.systemPromptId))
  const systemPrompts = from.systemPrompts.filter((p) => prompts.has(p.id) && !known.has(p.id))
  const used = new Set(imported.map((s) => s.params.providerId))
  const providers = Object.values(from.providers).filter((p) => used.has(p.id) && !current.providers[p.id])
  if (!systemPrompts.length && !providers.length) return current
  return {
    ...current,
    providers: { ...current.providers, ...Object.fromEntries(providers.map((p) => [p.id, p])) },
    systemPrompts: [...current.systemPrompts, ...systemPrompts]
  }
}
