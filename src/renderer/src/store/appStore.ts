import { create } from 'zustand'
import {
  AUX_RATIO,
  defaultParams,
  defaultSettings,
  DEFAULT_TITLE_PROMPT,
  defaultTree,
  newSessionParams as paramsFromSettings,
  normalizeParams,
  RECENT_PARAMS_KEEP,
  RECENT_SESSIONS,
  TOC_WIDTH
} from '@shared/defaults'
import {
  DEFAULT_SESSION_TITLE,
  TEMP_SESSION_TITLE,
  UNCATEGORIZED_ID,
  type Attachment,
  type ChatEvent,
  type ChatHistoryItem,
  type AuxRect,
  type AuxWindowAction,
  type AuxWindowData,
  type ChatParams,
  type ModelInfo,
  type ExpiredFile,
  type Folder,
  type PendingFile,
  type ProviderConfig,
  type SessionData,
  type SessionMeta,
  type Settings,
  type TrashItem,
  type TrashRetention,
  type Tree,
  type Turn
} from '@shared/types'
import { OAUTH_PROVIDERS, providerProblem } from '@shared/providers'
import { addToTree, coversTurns, importSettings, type BackupFile, type ImportOptions } from '@shared/backup'
import { IMPORT_MODEL_LABEL, type ImportedChat, type ImportSource } from '@shared/chatImport'
import { appendDraft } from '../lib/drafts'
import { initOAuth, useOAuth } from './oauthStore'
import { alertDialog, choiceDialog, confirmDialog, showToast, useUi } from './uiStore'

const api = window.api

/** 本页面是辅助窗口的小窗（独立的系统窗口）：只显示主窗口推送的内容，不读写数据，操作转给主窗口 */
export const AUX_WINDOW = new URLSearchParams(location.search).has('auxWindow')

export const newId = (): string => crypto.randomUUID().replace(/-/g, '').slice(0, 20)

interface StreamInfo {
  requestId: string
  sessionId: string
  turnId: string
}

interface AppState {
  ready: boolean
  settings: Settings
  tree: Tree
  dataDir: string
  version: string
  /** 已加载到内存的会话内容 */
  sessions: Record<string, SessionData>
  /** 每个会话中处于展开状态的轮次（仅内存，不写盘；未列出的轮次为收起状态） */
  expanded: Record<string, Record<string, boolean>>
  /** 辅助窗口中处于展开状态的轮次（仅内存），按主会话索引 */
  auxExpanded: Record<string, Record<string, boolean>>
  /** 正在生成的请求，按会话 ID 索引 */
  streams: Record<string, StreamInfo>
  /**
   * 预览中的标签页（仅内存）：在目录树中单击打开，单击别的会话时自动关闭；
   * 双击会话、点击或在输入框中打字、开始生成后转为固定的标签页
   */
  preview: string | null
  /** 正从分屏拖出小窗的主会话（松开前） */
  auxWinDrag: string | null
  /** 小窗正被拖到会话区右边界（显示分屏预览） */
  auxDockHint: boolean
  /** 正在用大模型生成会话名的会话（直到提示框关闭） */
  naming: Record<string, boolean>
}

export const useApp = create<AppState>(() => ({
  ready: false,
  settings: defaultSettings(),
  tree: defaultTree(),
  dataDir: '',
  version: '',
  sessions: {},
  expanded: {},
  auxExpanded: {},
  auxWinDrag: null,
  auxDockHint: false,
  naming: {},
  streams: {},
  preview: null
}))

const get = useApp.getState
const set = useApp.setState

// =====================================================================
// 持久化（防抖写盘，关闭窗口前统一 flush）
// =====================================================================
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const pendingTasks = new Map<string, () => Promise<void>>()

function schedule(key: string, task: () => Promise<void>, delay = 400): void {
  clearTimeout(timers.get(key))
  pendingTasks.set(key, task)
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key)
      const t = pendingTasks.get(key)
      pendingTasks.delete(key)
      t?.().catch((e) => showToast(`保存失败：${(e as Error).message}`))
    }, delay)
  )
}

/** 上次提示加密失败时的 Key：未改动则不重复提示（切换标签等操作也会保存设置） */
let warnedKeys = ''
async function saveSettingsNow(): Promise<void> {
  const { settings } = get()
  const keys = JSON.stringify(Object.values(settings.providers).map((p) => p.apiKey))
  if (await api.saveSettings(settings)) warnedKeys = ''
  else if (keys !== warnedKeys) {
    warnedKeys = keys
    showToast('密钥加密失败')
  }
}
const saveSettingsSoon = (): void => schedule('settings', saveSettingsNow)
const saveTreeSoon = (): void => schedule('tree', () => api.saveTree(get().tree))
function saveSessionSoon(id: string, delay = 400): void {
  schedule(`session:${id}`, async () => {
    const s = get().sessions[id]
    if (s && get().tree.sessions.some((m) => m.id === id)) await api.saveSession(s)
  }, delay)
}

/** 窗口关闭前调用：停止所有生成并保存全部数据 */
export async function flushOnClose(): Promise<void> {
  // 关闭程序时仍在生成的回复标记为已停止
  for (const st of Object.values(get().streams)) {
    flushDeltas()
    patchTurn(st.sessionId, st.turnId, (m) => ({ ...m, status: 'stopped' }))
    saveSessionSoon(st.sessionId)
    void api.chatAbort(st.requestId)
  }
  // 退出程序也算关闭当前页面
  const { activeTab } = get().settings.ui
  if (activeTab) rememberParams(activeTab)
  await flushAll()
}

/** 立即执行所有待写盘任务 */
export async function flushAll(): Promise<void> {
  const tasks = [...pendingTasks.values()]
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
  pendingTasks.clear()
  await Promise.allSettled(tasks.map((t) => t()))
}

// =====================================================================
// 初始化
// =====================================================================
export async function init(): Promise<void> {
  const st = await api.getInitialState()
  const settings = st.settings
  const ids = new Set(st.tree.sessions.map((s) => s.id))
  settings.ui.openTabs = settings.ui.openTabs.filter((id) => ids.has(id))
  if (!settings.ui.activeTab || !settings.ui.openTabs.includes(settings.ui.activeTab)) {
    settings.ui.activeTab = settings.ui.openTabs[0] ?? null
  }
  const sessions: Record<string, SessionData> = {}
  await Promise.all(
    settings.ui.openTabs.map(async (id) => {
      sessions[id] = normalizeSession(await api.loadSession(id), id, settings)
    })
  )
  initOAuth(st.logins)
  set({ ready: true, settings, tree: st.tree, dataDir: st.dataDir, version: st.version, sessions })
  void seedRecentParams()
  api.onChatEvent(handleChatEvent)
  api.onFlushRequest(flushOnClose)
  api.onAuxWindowAction(handleAuxWindowAction)
  // 清除回收站中超过保存时间的内容：启动时一次，之后每小时检查
  void purgeExpiredTrash()
  setInterval(() => void purgeExpiredTrash(), 3600_000)
}

/** 新会话的初始参数（只参照仍在目录树中的会话） */
function newSessionParams(settings: Settings): ChatParams {
  const ids = new Set(get().tree.sessions.map((m) => m.id))
  return paramsFromSettings(settings, (id) => ids.has(id))
}

/** 记下发送时会话的模型和设置，供新会话参照 */
function recordParams(sessionId: string, params: ChatParams): void {
  updateSettings((s) => ({
    ...s,
    recentParams: [{ sessionId, params }, ...s.recentParams.filter((r) => r.sessionId !== sessionId)].slice(
      0,
      RECENT_PARAMS_KEEP
    )
  }))
}

/**
 * 升级前没有发送记录：用最近更新过的几个有对话的会话补上，
 * 这样升级后的第一个新会话就按最近的会话决定设置
 */
async function seedRecentParams(): Promise<void> {
  if (get().settings.recentParams.length) return
  const metas = [...get().tree.sessions].sort((a, b) => b.updatedAt - a.updatedAt)
  const found: { sessionId: string; params: ChatParams }[] = []
  for (const m of metas) {
    if (found.length >= RECENT_SESSIONS) break
    const data = get().sessions[m.id] ?? (await api.loadSession(m.id).catch(() => null))
    if (data?.turns?.length) found.push({ sessionId: m.id, params: normalizeParams(data.params) })
  }
  // 加载期间已经发送过的以实际记录为准
  if (found.length && !get().settings.recentParams.length) updateSettings((s) => ({ ...s, recentParams: found }))
}

/** 内容文件缺失或损坏的会话：显示为空，但不能当作空会话自动删除 */
const unreadable = new Set<string>()

function normalizeSession(data: SessionData | null, id: string, settings: Settings): SessionData {
  if (data) unreadable.delete(id)
  else unreadable.add(id)
  if (!data) return { id, params: newSessionParams(settings), turns: [] }
  return { ...data, id, params: normalizeParams(data.params), turns: data.turns ?? [] }
}

// =====================================================================
// 设置
// =====================================================================
export function updateSettings(fn: (s: Settings) => Settings): void {
  set({ settings: fn(get().settings) })
  saveSettingsSoon()
}

export function updateProvider(id: string, patch: Partial<ProviderConfig>): void {
  updateSettings((s) => ({ ...s, providers: { ...s.providers, [id]: { ...s.providers[id], ...patch } } }))
}

/** 从厂商获取模型列表，保留是否选用、备注和手动添加的模型；返回获取到的个数 */
export async function refreshModels(id: string): Promise<number> {
  const remote = await api.listModels(get().settings.providers[id])
  const { models } = get().settings.providers[id]
  const existing = new Map(models.map((m) => [m.id, m]))
  const merged = remote.map((r): ModelInfo => {
    const { enabled = false, note } = existing.get(r.id) ?? {}
    return { id: r.id, name: r.name, enabled, note }
  })
  for (const m of models) if (!remote.some((r) => r.id === m.id) && m.custom) merged.push(m)
  updateProvider(id, { models: merged })
  return remote.length
}

/** 删除自定义的厂商；用它生成会话名的改回使用会话自己的模型 */
export function deleteProvider(id: string): void {
  updateSettings((s) => {
    const { [id]: _deleted, ...providers } = s.providers
    const titleGen = s.titleGen.providerId === id ? { ...s.titleGen, providerId: '', model: '' } : s.titleGen
    return { ...s, providers, titleGen }
  })
}

function updateUi(patch: Partial<Settings['ui']>): void {
  updateSettings((s) => ({ ...s, ui: { ...s.ui, ...patch } }))
}

// =====================================================================
// 标签页
// =====================================================================
/** 把会话内容加载到内存（打开标签页前） */
async function loadForTab(id: string): Promise<void> {
  let data = get().sessions[id]
  if (!data) data = normalizeSession(await api.loadSession(id), id, get().settings)
  set((s) => ({
    sessions: { ...s.sessions, [id]: data },
    // 新打开的会话：所有轮次均为收起状态
    expanded: { ...s.expanded, [id]: {} }
  }))
}

/** 「最近」栏记下的会话数（显示其中仍在目录中的前 RECENT_SHOW 个） */
const RECENT_KEEP = 20
export const RECENT_SHOW = 5

/** 会话被正式打开（固定打开、预览转为固定、切换到固定的标签页）：排到「最近」栏的最前 */
function noteRecent(id: string): void {
  const r = get().settings.ui.recentSessions
  if (r[0] !== id) updateUi({ recentSessions: [id, ...r.filter((x) => x !== id)].slice(0, RECENT_KEEP) })
}

/** 记下选择要发送的文件时所在的文件夹 */
export function setFileDialogDir(dir: string): void {
  if (get().settings.ui.fileDialogDir !== dir) updateUi({ fileDialogDir: dir })
}

/** 在 设置 → 关于 中看过了新版本：不再显示提示红点 */
export function markUpdateSeen(version: string): void {
  if (get().settings.ui.seenUpdate !== version) updateUi({ seenUpdate: version })
}

/** 展开或收起「最近」栏 */
export function toggleRecent(): void {
  updateUi({ recentCollapsed: !get().settings.ui.recentCollapsed })
}

/** 打开会话为固定的标签页（已在预览中的转为固定） */
export async function openTab(id: string): Promise<void> {
  if (!get().settings.ui.openTabs.includes(id)) await loadForTab(id)
  // 读取完再转为固定：读取期间可能被单击预览打开（快速双击时）
  pinTab(id)
  const ui = get().settings.ui
  if (!ui.openTabs.includes(id)) updateUi({ openTabs: [...ui.openTabs, id], activeTab: id })
  else updateUi({ activeTab: id })
  noteRecent(id)
}

/**
 * 在目录树中单击会话：预览打开。
 * 之前预览中（尚未转为固定）的标签页随之关闭，新的预览标签放在它的位置；已打开的会话直接切换过去。
 * 关闭预览标签只是收起标签，不删除空会话，也不把临时会话送入回收站。
 */
export async function openPreview(id: string): Promise<void> {
  if (get().settings.ui.openTabs.includes(id)) {
    updateUi({ activeTab: id })
    if (get().preview !== id) noteRecent(id)
    const prev = get().preview
    if (prev && prev !== id) releaseTab(prev)
    return
  }
  await loadForTab(id)
  // 读取期间已被打开（如快速双击时已固定打开）：不再改为预览
  if (get().settings.ui.openTabs.includes(id)) return
  const prev = get().preview
  const tabs = get().settings.ui.openTabs.filter((t) => t !== id)
  const i = prev ? tabs.indexOf(prev) : -1
  if (i >= 0) tabs.splice(i + 1, 0, id)
  else tabs.push(id)
  updateUi({ openTabs: tabs, activeTab: id })
  set({ preview: id })
  if (prev && prev !== id) releaseTab(prev)
}

/** 切换到已打开的标签页（预览中的保持预览） */
export function activateTab(id: string): void {
  if (!get().settings.ui.openTabs.includes(id)) return
  updateUi({ activeTab: id })
  if (get().preview !== id) noteRecent(id)
}

/** 预览中的标签页转为固定的标签页 */
export function pinTab(id: string): void {
  if (get().preview !== id) return
  set({ preview: null })
  noteRecent(id)
}

/** 没有任何对话的会话（内容文件缺失或损坏的不算） */
const isEmptySession = (id: string): boolean => get().sessions[id]?.turns.length === 0 && !unreadable.has(id)

/**
 * 用户关闭标签页（可一次关闭多个）。
 * 有内容的临时会话确认后移入回收站，取消则所有标签都不关闭；空会话直接删除。
 */
export async function closeTabs(ids: string[]): Promise<void> {
  // 对话框打开时忽略快捷键触发的关闭，否则会覆盖正在等待的确认框
  if (useUi.getState().dialog) return
  const temps = get().tree.sessions.filter((m) => m.temporary && ids.includes(m.id) && !isEmptySession(m.id))
  if (temps.length) {
    const message = temps.length === 1 ? `临时会话「${temps[0].title}」` : `共 ${temps.length} 个临时会话`
    if (!(await confirmDialog('对话将送入回收站', message))) return
  }
  // 当前页面最后关闭：一次关闭多个时，新会话沿用当前页面的设置
  const { activeTab } = get().settings.ui
  const ordered = [...ids.filter((id) => id !== activeTab), ...ids.filter((id) => id === activeTab)]
  for (const id of ordered) {
    if (temps.some((m) => m.id === id)) trashSession(id)
    else closeTab(id)
  }
}

/** 关闭单个标签页；没有任何对话的会话同时直接删除（不进回收站） */
function closeTab(id: string): void {
  const empty = isEmptySession(id)
  // 先移出目录树，这样 releaseTab 触发的待写盘任务会跳过该会话
  if (empty) updateTree((t) => ({ ...t, sessions: t.sessions.filter((s) => s.id !== id) }))
  releaseTab(id)
  if (empty) {
    // 先保存目录树再删文件，理由同 purgeTrash
    void api
      .saveTree(get().tree)
      .then(() => api.deleteSession(id))
      .catch((e) => showToast(`删除空会话失败：${(e as Error).message}`))
  }
}

/** 记下关闭的页面的模型和设置，供新会话沿用 */
function rememberParams(id: string): void {
  const params = get().sessions[id]?.params
  if (params && !unreadable.has(id)) updateSettings((s) => ({ ...s, lastParams: params }))
}

/** 关闭标签页并释放内存，不删除会话 */
function releaseTab(id: string): void {
  const ui = get().settings.ui
  const idx = ui.openTabs.indexOf(id)
  if (idx < 0) return
  if (get().preview === id) set({ preview: null })
  rememberParams(id)
  const openTabs = ui.openTabs.filter((t) => t !== id)
  let activeTab = ui.activeTab
  if (activeTab === id) activeTab = openTabs[Math.min(idx, openTabs.length - 1)] ?? null
  updateUi({ openTabs, activeTab })
  // 关闭后再打开的会话不打开辅助窗口（恢复默认状态）
  if (get().sessions[id]?.aux) {
    updateSession(id, (s) => {
      const { aux: _a, ...rest } = s
      return rest
    })
    saveSessionSoon(id)
  }
  // 未在生成中的会话从内存中释放（生成中的保留到完成后写盘；辅助窗口中正在显示的也保留）
  if (!get().streams[id] && visibleAux() !== id) dropFromMemory(id)
}

/** 立即写盘尚未保存的修改，并从内存中释放会话 */
function dropFromMemory(id: string): void {
  const pending = pendingTasks.get(`session:${id}`)
  if (pending) {
    clearTimeout(timers.get(`session:${id}`))
    timers.delete(`session:${id}`)
    pendingTasks.delete(`session:${id}`)
    void pending()
  }
  set((s) => {
    const sessions = { ...s.sessions }
    delete sessions[id]
    return { sessions }
  })
}

export function moveTab(id: string, beforeId: string | null): void {
  const tabs = get().settings.ui.openTabs.filter((t) => t !== id)
  const i = beforeId ? tabs.indexOf(beforeId) : -1
  if (i < 0) tabs.push(id)
  else tabs.splice(i, 0, id)
  updateUi({ openTabs: tabs })
}

export function setTocWidth(w: number): void {
  updateUi({ tocWidth: Math.round(Math.min(TOC_WIDTH.max, Math.max(TOC_WIDTH.min, w))) })
}

export function setSidebarCollapsed(collapsed: boolean): void {
  updateUi({ sidebarCollapsed: collapsed })
}

export function setSidebarWidth(w: number): void {
  updateUi({ sidebarWidth: Math.round(Math.min(520, Math.max(180, w))) })
}

// =====================================================================
// 目录树
// =====================================================================
function updateTree(fn: (t: Tree) => Tree): void {
  set({ tree: fn(get().tree) })
  saveTreeSoon()
}

function touchMeta(id: string, patch: Partial<SessionMeta>): void {
  updateTree((t) => ({ ...t, sessions: t.sessions.map((m) => (m.id === id ? { ...m, ...patch } : m)) }))
}

export function expandFolder(id: string): void {
  const c = get().settings.ui.collapsedFolders
  if (c.includes(id)) updateUi({ collapsedFolders: c.filter((f) => f !== id) })
}

/** 用户手动展开或折叠文件夹（「未分类」不在逐层展开的范围内，展开或折叠它不影响按钮的进度） */
export function toggleFolder(id: string): void {
  const c = get().settings.ui.collapsedFolders
  if (id !== UNCATEGORIZED_ID) resetFoldCycle()
  updateUi({ collapsedFolders: c.includes(id) ? c.filter((f) => f !== id) : [...c, id] })
}

/** 在左侧目录中定位会话：只展开它所在的文件夹及所有上级文件夹，其余文件夹全部折叠 */
export function revealSession(id: string): void {
  const { tree } = get()
  const meta = tree.sessions.find((m) => m.id === id)
  if (!meta) return
  const keep = new Set(ancestorChain(tree, meta.folderId).map((f) => f.id))
  resetFoldCycle()
  updateUi({ collapsedFolders: tree.folders.filter((f) => !keep.has(f.id)).map((f) => f.id) })
}

/**
 * 「将文件夹全部折叠，继续点击则逐层展开」按钮的进度（只管文件夹，不含「最近」和「未分类」）。距上次按键超过 FOLD_CYCLE_RESET_MS，
 * 或期间文件夹的展开、折叠状态被改动过（手动点文件夹、双击标签定位会话等），再按视为第一次按
 */
const FOLD_CYCLE_RESET_MS = 10_000
let foldCycle = { level: 0, at: -Infinity, state: '' }

function resetFoldCycle(): void {
  foldCycle = { level: 0, at: -Infinity, state: '' }
}

/** 折叠状态的比较用：现存文件夹中折叠的那些（不含「未分类」） */
function foldState(tree: Tree, collapsed: string[]): string {
  const c = new Set(collapsed)
  return tree.folders
    .filter((f) => f.id !== UNCATEGORIZED_ID && c.has(f.id))
    .map((f) => f.id)
    .sort()
    .join('|')
}

/**
 * 依次：全部折叠 → 展开第一层 → 展开前两层 → … → 全部展开 → 全部折叠。
 * 第一次按时若已经全部折叠，直接展开第一层（否则按了看不出变化）。「未分类」保持原样
 */
export function cycleFolderLevels(): void {
  const { tree, settings } = get()
  const depths = tree.folders
    .filter((f) => f.id !== UNCATEGORIZED_ID)
    .map((f) => ({ id: f.id, depth: ancestorChain(tree, f.id).length }))
  const maxDepth = Math.max(0, ...depths.map((d) => d.depth))
  const collapsedAt = (level: number): string[] => depths.filter((d) => d.depth > level).map((d) => d.id)
  const now = performance.now()
  const current = foldState(tree, settings.ui.collapsedFolders)
  const first = now - foldCycle.at > FOLD_CYCLE_RESET_MS || current !== foldCycle.state
  let level = first ? 0 : foldCycle.level + 1
  if (level > maxDepth) level = 0
  if (first && maxDepth > 0 && foldState(tree, collapsedAt(0)) === current) level = 1
  const collapsedFolders = collapsedAt(level)
  foldCycle = { level, at: now, state: foldState(tree, collapsedFolders) }
  if (settings.ui.collapsedFolders.includes(UNCATEGORIZED_ID)) collapsedFolders.push(UNCATEGORIZED_ID)
  updateUi({ collapsedFolders })
}

export async function createSession(folderId: string = UNCATEGORIZED_ID, temporary = false): Promise<string> {
  const id = newId()
  const now = Date.now()
  const meta: SessionMeta = { id, title: DEFAULT_SESSION_TITLE, folderId, createdAt: now, updatedAt: now }
  if (temporary) Object.assign(meta, { title: TEMP_SESSION_TITLE, temporary })
  const data: SessionData = { id, params: newSessionParams(get().settings), turns: [] }
  updateTree((t) => ({ ...t, sessions: [...t.sessions, meta] }))
  // 排在所在文件夹的最前面
  placeEntry('session', id, folderId, firstKey(folderId, `s:${id}`))
  set((s) => ({ sessions: { ...s.sessions, [id]: data } }))
  expandFolder(folderId)
  await api.saveSession(data)
  await openTab(id)
  return id
}

/**
 * 复制会话：内容、设置、随提问发送的文件都相同，名称后加「（复制）」，排在原会话的下面，不打开。
 * 正在生成的回复复制到目前为止的部分。返回新会话的 ID；内容无法读取时返回 null
 */
export async function duplicateSession(id: string): Promise<string | null> {
  if (get().streams[id]) flushDeltas()
  const source = get().sessions[id] ?? (await api.loadSession(id).catch(() => null))
  if (!source || unreadable.has(id)) {
    showToast('这个会话的内容无法读取，没有复制')
    return null
  }
  const copyId = newId()
  // 辅助窗口恢复为没有打开
  const { aux: _a, ...rest } = source
  const turns = rest.turns.map((t) =>
    t.model.status === 'streaming' ? { ...t, model: { ...t.model, status: 'stopped' as const } } : t
  )
  await api.copySessionFiles(id, copyId)
  await api.saveSession({ ...rest, id: copyId, turns })
  const { tree } = get()
  const meta = tree.sessions.find((m) => m.id === id)
  // 复制期间原会话被删除
  if (!meta) {
    await api.deleteSession(copyId)
    return null
  }
  const siblings = childEntries(tree, meta.folderId)
  const next = siblings[siblings.findIndex((e) => e.item.id === id) + 1]
  const now = Date.now()
  const copy: SessionMeta = { ...meta, id: copyId, title: `${meta.title}（复制）`, createdAt: now, updatedAt: now }
  updateTree((t) => ({ ...t, sessions: [...t.sessions, copy] }))
  placeEntry('session', copyId, meta.folderId, next ? entryKey(next) : null)
  return copyId
}

/**
 * 导入从其他程序导出的会话，放入「未分类」（不打开标签页），按传入的顺序排列（第一个在最前）；
 * 回答显示的模型名为来源的名称。返回新会话的 ID
 */
export async function importChats(chats: ImportedChat[], source: ImportSource): Promise<string[]> {
  const label = IMPORT_MODEL_LABEL[source]
  const now = Date.now()
  const metas: SessionMeta[] = []
  for (const [i, chat] of chats.entries()) {
    const id = newId()
    const data: SessionData = {
      id,
      params: newSessionParams(get().settings),
      turns: chat.turns.map((t) => {
        const at = t.at ?? now
        const model: Turn['model'] =
          t.model || t.thoughts
            ? { text: t.model, modelId: label, status: t.incomplete ? 'stopped' : 'done', finishedAt: at }
            : t.error
              ? { text: '', modelId: label, status: 'error', error: t.error }
              : // 没有回答的提问
                { text: '', modelId: label, status: 'stopped' }
        if (t.thoughts) model.thoughts = t.thoughts
        if (t.sources?.length) model.sources = t.sources
        return { id: newId(), user: { text: t.user, createdAt: at }, model }
      })
    }
    await api.saveSession(data)
    // 同时导入的多个会话按创建时间排列：越靠前的越新
    metas.push({ id, title: chat.title, folderId: UNCATEGORIZED_ID, createdAt: now - i, updatedAt: now })
  }
  updateTree((t) => ({ ...t, sessions: [...t.sessions, ...metas] }))
  expandFolder(UNCATEGORIZED_ID)
  return metas.map((m) => m.id)
}

export interface BackupImportResult {
  imported: number
  /** 现有会话中已有相同内容、没有重复导入的 */
  existing: number
  /** 备份中缺少内容的 */
  failed: number
}

/**
 * 导入备份中的会话。与现有会话合并时，同一会话（ID 相同）不重复导入：现有的内容不少于备份的，保持不变；
 * 备份比现有的多出后续对话的，补到现有会话中；两边各有不同内容的，备份中的另存为一个会话。
 * 替换现有会话时，现有的文件夹和会话放入回收站。
 */
export async function importBackup(backup: BackupFile, options: ImportOptions): Promise<BackupImportResult> {
  // 下面会读取现有会话的文件，先写完待保存的内容
  await flushAll()
  const replace = options.existing === 'replace'
  const { sessions: own, trash } = get().tree
  const ownIds = new Set(own.map((m) => m.id))
  const used = new Set([...own, ...trash.flatMap((i) => i.sessions)].map((m) => m.id))
  const contents = new Map(backup.sessions.map((s) => [s.id, s]))
  const metas: SessionMeta[] = []
  const written: SessionData[] = []
  const result = { imported: 0, existing: 0, failed: 0 }

  for (const { temporary: _t, ...meta } of backup.tree.sessions) {
    const saved = contents.get(meta.id)
    if (!saved) {
      result.failed++
      continue
    }
    let id = meta.id
    // 辅助窗口中的会话不一定在备份中，恢复为没有打开
    const { aux: _a, ...data }: SessionData = {
      ...saved,
      params: normalizeParams(saved.params),
      turns: saved.turns ?? []
    }
    if (!replace && ownIds.has(id)) {
      const mine = get().sessions[id] ?? (await api.loadSession(id))
      const turns = mine?.turns ?? []
      if (mine && coversTurns(turns, data.turns)) {
        result.existing++
        continue
      }
      if (coversTurns(data.turns, turns)) {
        const merged: SessionData = { ...mine, ...data, params: mine?.params ?? data.params }
        if (get().sessions[id]) set((s) => ({ sessions: { ...s.sessions, [id]: merged } }))
        await api.saveSession(merged)
        unreadable.delete(id)
        touchMeta(id, { updatedAt: Math.max(meta.updatedAt, own.find((m) => m.id === id)?.updatedAt ?? 0) })
        written.push(merged)
        result.imported++
        continue
      }
    }
    // 与现有的、回收站中的会话重复，或不能作为文件名的 ID：换一个，随提问发送的文件也复制一份
    if (used.has(id) || !/^[\w-]+$/.test(id)) {
      id = newId()
      if (used.has(meta.id)) await api.copySessionFiles(meta.id, id)
    }
    used.add(id)
    await api.saveSession({ ...data, id })
    written.push({ ...data, id })
    metas.push({ ...meta, id })
    result.imported++
  }

  if (replace) for (const m of get().tree.sessions) retireSession(m.id)
  updateTree((t) =>
    addToTree(replace ? trashAll(t) : t, { folders: backup.tree.folders, sessions: metas }, options.folders, newId)
  )
  const added = new Set(metas.map((m) => m.id))
  if (get().tree.sessions.some((m) => added.has(m.id) && m.folderId === UNCATEGORIZED_ID)) expandFolder(UNCATEGORIZED_ID)
  updateSettings((s) => importSettings(s, backup.settings, written, options.settings))
  await flushAll()
  return result
}

export function createFolder(parentId: string | null, name = '新建文件夹'): string {
  const id = newId()
  const folder: Folder = { id, name, parentId, createdAt: Date.now() }
  updateTree((t) => ({ ...t, folders: [...t.folders, folder] }))
  // 排在同级的最前面
  placeEntry('folder', id, parentId, firstKey(parentId, `f:${id}`))
  if (parentId) expandFolder(parentId)
  return id
}

/**
 * 「新建文件夹」按钮的目标位置：选中的文件夹；以下情况为最外层：
 * 未选中文件夹、选中「未分类」（不能有子文件夹）、选中项因上级折叠而看不见。
 */
export function newFolderParent(selectedFolderId: string | null): string | null {
  const { tree, settings } = get()
  if (!selectedFolderId || selectedFolderId === UNCATEGORIZED_ID) return null
  const [self, ...parents] = ancestorChain(tree, selectedFolderId)
  if (!self || parents.some((f) => settings.ui.collapsedFolders.includes(f.id))) return null
  return self.id
}

export function renameFolder(id: string, name: string): void {
  if (id === UNCATEGORIZED_ID || !name.trim()) return
  updateTree((t) => ({ ...t, folders: t.folders.map((f) => (f.id === id ? { ...f, name: name.trim() } : f)) }))
}

/** 临时会话转为正式会话；名称仍是默认的「临时会话」时改为「新会话」 */
export function makeSessionPermanent(id: string): void {
  updateTree((t) => ({
    ...t,
    sessions: t.sessions.map((m) => {
      if (m.id !== id || !m.temporary) return m
      const { temporary: _t, ...rest } = m
      return m.title === TEMP_SESSION_TITLE ? { ...rest, title: DEFAULT_SESSION_TITLE } : rest
    })
  }))
}

export function renameSession(id: string, title: string): void {
  if (!title.trim()) return
  touchMeta(id, { title: title.trim() })
}

// ---------- 用大模型生成会话名 ----------
/** 等待模型返回会话名的最长时间 */
const TITLE_TIMEOUT_MS = 60_000

/** 去掉模型回复中多余的部分：只取第一行，去掉「标题：」前缀、引号和句末标点 */
export function cleanTitle(text: string): string {
  let t =
    text
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ?? ''
  t = t.replace(/^(?:会话名|会话标题|标题|title)\s*[:：]\s*/i, '')
  t = t.replace(/^[*#\s]+|[*\s]+$/g, '')
  // 引号和句末标点可能交替出现（如「…」。），反复去掉直到不再变化
  for (let prev = ''; prev !== t; ) {
    prev = t
    t = t
      .replace(/^["'“”‘’「」『』《》【】]+|["'“”‘’「」『』《》【】]+$/g, '')
      .replace(/[。．.！!？?，,；;：:、]+$/, '')
      .trim()
  }
  return t.slice(0, 80)
}

const PROVIDER_DELETED = '这个会话使用的厂商已被删除，请重新选择模型。'

/** 把会话中所有提问（不含回复和文件）发给设置中的模型，返回建议的会话名 */
function requestTitle(sessionId: string): Promise<string> {
  const { settings, sessions } = get()
  const s = sessions[sessionId]
  const questions = (s?.turns ?? []).map((t) => t.user.text.trim()).filter(Boolean)
  if (!questions.length) return Promise.reject(new Error('这个会话中还没有文字提问。'))
  const gen = settings.titleGen
  const providerId = gen.providerId || s.params.providerId
  const model = gen.providerId ? gen.model : s.params.model
  const provider = settings.providers[providerId]
  if (!provider) return Promise.reject(new Error(PROVIDER_DELETED))
  const problem = providerProblem(provider, useOAuth.getState().logins)
  if (problem) {
    const where = OAUTH_PROVIDERS[providerId] ? 'OAuth登录配置 中登录' : 'API配置 中填写'
    return Promise.reject(new Error(`${problem}请在 设置 → ${where}，或在 设置 → 会话 中换用其他模型。`))
  }
  const text = questions.map((q, i) => `【提问 ${i + 1}】\n${q}`).join('\n\n')
  const requestId = newId()
  return new Promise((resolve, reject) => {
    let reply = ''
    const finish = (err: Error | null): void => {
      clearTimeout(timer)
      off()
      if (err) return reject(err)
      const title = cleanTitle(reply)
      if (title) resolve(title)
      else reject(new Error('模型没有返回会话名。'))
    }
    const off = api.onChatEvent((e) => {
      if (e.requestId !== requestId) return
      if (e.type === 'delta') reply += e.text ?? ''
      else if (e.type === 'error') finish(new Error(e.message))
      else if (e.type === 'done') finish(e.aborted ? new Error('请求已中止。') : null)
    })
    const timer = setTimeout(() => {
      void api.chatAbort(requestId)
      finish(new Error(`模型超过 ${TITLE_TIMEOUT_MS / 1000} 秒没有返回，请稍后重试。`))
    }, TITLE_TIMEOUT_MS)
    api
      .chatStart({
        requestId,
        sessionId,
        provider,
        // 只用模型本身，不带该会话的联网搜索等工具
        params: { ...defaultParams(), providerId, model },
        systemInstruction: gen.prompt.trim() || DEFAULT_TITLE_PROMPT,
        history: [{ role: 'user', text }]
      })
      .catch((e) => finish(e as Error))
  })
}

/** 用大模型给会话起名：完成后询问是否采用；失败或超时也提示。提示框关闭前不能再次生成 */
export async function suggestTitle(sessionId: string): Promise<void> {
  if (get().naming[sessionId]) return
  set((st) => ({ naming: { ...st.naming, [sessionId]: true } }))
  try {
    const title = await requestTitle(sessionId)
    const ok = await confirmDialog('', `是否采用该会话名：${title}`, { okText: '是', cancelText: '否' })
    // 等待期间会话被删除的不再改名
    if (ok && get().tree.sessions.some((m) => m.id === sessionId)) renameSession(sessionId, title)
  } catch (e) {
    await alertDialog('', `自动生成会话名失败：${(e as Error).message}`)
  } finally {
    set((st) => {
      const naming = { ...st.naming }
      delete naming[sessionId]
      return { naming }
    })
  }
}

/** 返回文件夹及其所有子孙文件夹的 ID */
export function descendantFolderIds(tree: Tree, id: string): Set<string> {
  const out = new Set<string>([id])
  let grew = true
  while (grew) {
    grew = false
    for (const f of tree.folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id)
        grew = true
      }
    }
  }
  return out
}

// =====================================================================
// 删除与回收站
// =====================================================================

/** 从 folderId 开始向上的文件夹链（直接上级在前） */
function ancestorChain(tree: Tree, folderId: string | null): Folder[] {
  const byId = new Map(tree.folders.map((f) => [f.id, f]))
  const chain: Folder[] = []
  let cur = folderId ? byId.get(folderId) : undefined
  while (cur && !chain.includes(cur)) {
    chain.push(cur)
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  }
  return chain
}

/** 结束会话的一切活动并写盘：中止生成（保留已生成的部分）、关闭标签、释放内存 */
function retireSession(id: string): void {
  const st = get().streams[id]
  if (st) {
    flushDeltas()
    requests.delete(st.requestId)
    patchTurn(id, st.turnId, (m) => ({ ...m, status: 'stopped', finishedAt: Date.now() }))
    set((s) => {
      const streams = { ...s.streams }
      delete streams[id]
      return { streams }
    })
    void api.chatAbort(st.requestId)
    saveSessionSoon(id)
  }
  releaseTab(id)
  // 标签已关闭但仍在后台生成的会话：releaseTab 不会处理，这里补上写盘与释放
  if (get().sessions[id]) {
    void pendingTasks.get(`session:${id}`)?.()
    set((s) => {
      const sessions = { ...s.sessions }
      delete sessions[id]
      return { sessions }
    })
  }
  clearTimeout(timers.get(`session:${id}`))
  timers.delete(`session:${id}`)
  pendingTasks.delete(`session:${id}`)
}

const sessionTrashItem = (t: Tree, m: SessionMeta): TrashItem => ({
  id: newId(),
  kind: 'session',
  name: m.title,
  deletedAt: Date.now(),
  ancestors: ancestorChain(t, m.folderId),
  folders: [],
  sessions: [m]
})

/** 文件夹连同其子文件夹和会话 */
function folderTrashItem(t: Tree, folder: Folder): TrashItem {
  const ids = descendantFolderIds(t, folder.id)
  return {
    id: newId(),
    kind: 'folder',
    name: folder.name,
    deletedAt: Date.now(),
    ancestors: ancestorChain(t, folder.parentId),
    folders: [folder, ...t.folders.filter((f) => ids.has(f.id) && f.id !== folder.id)],
    sessions: t.sessions.filter((s) => ids.has(s.folderId))
  }
}

/** 把全部文件夹和会话放入回收站：最外层的文件夹各为一项，「未分类」中的会话各为一项 */
function trashAll(t: Tree): Tree {
  const items = childEntries(t, null)
    .filter((e): e is Extract<TreeEntry, { kind: 'folder' }> => e.kind === 'folder' && e.item.id !== UNCATEGORIZED_ID)
    .map((e) => folderTrashItem(t, e.item))
  const loose = t.sessions.filter((s) => s.folderId === UNCATEGORIZED_ID).map((s) => sessionTrashItem(t, s))
  return {
    folders: t.folders.filter((f) => f.id === UNCATEGORIZED_ID),
    sessions: [],
    trash: [...items, ...loose, ...t.trash]
  }
}

/** 把会话移入回收站 */
export function trashSession(id: string): void {
  const meta = get().tree.sessions.find((s) => s.id === id)
  if (!meta) return
  retireSession(id)
  updateTree((t) => {
    const item = sessionTrashItem(t, t.sessions.find((s) => s.id === id) ?? meta)
    return { ...t, sessions: t.sessions.filter((s) => s.id !== id), trash: [item, ...t.trash] }
  })
  showToast(`已将「${meta.title}」移到回收站`)
}

/** 把文件夹连同其子文件夹和会话作为一个整体移入回收站 */
export function trashFolder(id: string): void {
  if (id === UNCATEGORIZED_ID) {
    showToast('「未分类」是固定文件夹，不能删除')
    return
  }
  const folder = get().tree.folders.find((f) => f.id === id)
  if (!folder) return
  const ids = descendantFolderIds(get().tree, id)
  for (const s of get().tree.sessions.filter((x) => ids.has(x.folderId))) retireSession(s.id)
  updateTree((t) => ({
    folders: t.folders.filter((f) => !ids.has(f.id)),
    sessions: t.sessions.filter((s) => !ids.has(s.folderId)),
    trash: [folderTrashItem(t, folder), ...t.trash]
  }))
  showToast(`已将文件夹「${folder.name}」移到回收站`)
}

/**
 * 还原到原位置；原来的上级文件夹若已不存在则重新创建（与 Windows 回收站一致）。
 * 还原说明用户想保留，临时会话因此变为普通会话。
 */
export function restoreTrash(itemIds: string[]): void {
  const wanted = new Set(itemIds)
  updateTree((t) => {
    const folders = [...t.folders]
    const sessions = [...t.sessions]
    const folderIds = new Set(folders.map((f) => f.id))
    const sessionIds = new Set(sessions.map((s) => s.id))
    const addFolder = (f: Folder): void => {
      if (folderIds.has(f.id)) return
      folderIds.add(f.id)
      folders.push(f)
    }
    for (const item of t.trash) {
      if (!wanted.has(item.id)) continue
      // 只重建缺失的那一段上级；遇到仍存在的文件夹就挂在它下面
      for (const f of item.ancestors) {
        if (folderIds.has(f.id)) break
        addFolder(f)
      }
      item.folders.forEach(addFolder)
      for (const { temporary: _t, ...s } of item.sessions) {
        if (sessionIds.has(s.id)) continue
        sessionIds.add(s.id)
        sessions.push(folderIds.has(s.folderId) ? s : { ...s, folderId: UNCATEGORIZED_ID })
      }
    }
    return { ...t, folders, sessions, trash: t.trash.filter((i) => !wanted.has(i.id)) }
  })
}

/** 彻底删除回收站中的项目（不可恢复） */
export async function purgeTrash(itemIds: string[]): Promise<void> {
  const wanted = new Set(itemIds)
  const removed = get().tree.trash.filter((i) => wanted.has(i.id))
  if (!removed.length) return
  updateTree((t) => ({ ...t, trash: t.trash.filter((i) => !wanted.has(i.id)) }))
  // 先保存目录树再删文件：中途退出最多留下无用文件，不会出现指向空内容的会话
  await api.saveTree(get().tree)
  const { sessions, trash } = get().tree
  const inUse = new Set([...sessions, ...trash.flatMap((i) => i.sessions)].map((s) => s.id))
  for (const s of removed.flatMap((i) => i.sessions)) {
    if (!inUse.has(s.id)) await api.deleteSession(s.id)
  }
}

export const RETENTION_OPTIONS: { value: TrashRetention; label: string }[] = [
  { value: '1w', label: '一周' },
  { value: '1m', label: '一个月' },
  { value: '3m', label: '三个月' },
  { value: '6m', label: '半年' },
  { value: '1y', label: '一年' },
  { value: 'never', label: '不自动清除' }
]

/** 到期时间；null 表示不自动清除 */
export function trashExpiry(deletedAt: number, retention: TrashRetention): number | null {
  const d = new Date(deletedAt)
  if (retention === '1w') d.setDate(d.getDate() + 7)
  else if (retention === '1m') d.setMonth(d.getMonth() + 1)
  else if (retention === '3m') d.setMonth(d.getMonth() + 3)
  else if (retention === '6m') d.setMonth(d.getMonth() + 6)
  else if (retention === '1y') d.setFullYear(d.getFullYear() + 1)
  else return null
  return d.getTime()
}

export function expiredTrash(retention: TrashRetention): TrashItem[] {
  const now = Date.now()
  return get().tree.trash.filter((i) => {
    const t = trashExpiry(i.deletedAt, retention)
    return t !== null && t <= now
  })
}

export async function purgeExpiredTrash(): Promise<void> {
  await purgeTrash(expiredTrash(get().settings.trash.retention).map((i) => i.id)).catch((e) =>
    showToast(`清理回收站失败：${(e as Error).message}`)
  )
}

/** container 中排在最前的一项（不算 self 和「未分类」）；用于放入时排到最前（最外层的「未分类」始终在最后） */
function firstKey(container: string | null, self: string): string | null {
  const first = childEntries(get().tree, container).find(
    (e) => entryKey(e) !== self && !(e.kind === 'folder' && e.item.id === UNCATEGORIZED_ID)
  )
  return first ? entryKey(first) : null
}

/** 放入文件夹：排在该文件夹的最前面 */
export function moveSession(id: string, folderId: string): void {
  placeEntry('session', id, folderId, firstKey(folderId, `s:${id}`))
}

/** 文件夹能否移到 parentId 之下：不能放进「未分类」、自身或自己的子孙文件夹 */
export function canMoveFolder(tree: Tree, id: string, parentId: string | null): boolean {
  if (id === UNCATEGORIZED_ID || parentId === UNCATEGORIZED_ID) return false
  return !parentId || !descendantFolderIds(tree, id).has(parentId)
}

/** 放入文件夹（或最外层）：排在最前面 */
export function moveFolder(id: string, parentId: string | null): boolean {
  return placeEntry('folder', id, parentId, firstKey(parentId, `f:${id}`))
}

const collator = new Intl.Collator('zh-CN', { numeric: true })

/** 同级的显示顺序：没有排序位置的（新建或刚放入的）在前，其后按拖动排出的位置 */
function compareOrder(a: { order?: number }, b: { order?: number }): number | null {
  if (a.order === undefined && b.order === undefined) return null
  if (a.order === undefined) return -1
  if (b.order === undefined) return 1
  return a.order - b.order
}

/** 目录中的一项：文件夹或会话（同一文件夹中两者混合排序） */
export type TreeEntry = { kind: 'folder'; item: Folder } | { kind: 'session'; item: SessionMeta }

/** 一项的标识：f:<id> 或 s:<id> */
export const entryKey = (e: { kind: 'folder' | 'session'; item?: { id: string }; id?: string }): string =>
  `${e.kind === 'folder' ? 'f' : 's'}:${e.item?.id ?? e.id}`

/**
 * 显示顺序：「未分类」始终在最后；没有排序位置的（新建或刚放入的）在前，其后按拖动排出的位置；
 * 都没有排序位置时文件夹在前（按名称），会话在后（按创建时间，新的在前）
 */
export function compareEntries(a: TreeEntry, b: TreeEntry): number {
  if (a.kind === 'folder' && a.item.id === UNCATEGORIZED_ID) return 1
  if (b.kind === 'folder' && b.item.id === UNCATEGORIZED_ID) return -1
  const o = compareOrder(a.item, b.item)
  if (o !== null) return o
  if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
  if (a.kind === 'folder' && b.kind === 'folder') return collator.compare(a.item.name, b.item.name)
  return (b.item as SessionMeta).createdAt - (a.item as SessionMeta).createdAt
}

/** 文件夹（null 为最外层）中按显示顺序排列的子文件夹和会话 */
export function childEntries(tree: Tree, container: string | null): TreeEntry[] {
  const out: TreeEntry[] = tree.folders.filter((f) => f.parentId === container).map((item) => ({ kind: 'folder', item }))
  if (container !== null) {
    for (const item of tree.sessions) if (item.folderId === container) out.push({ kind: 'session', item })
  }
  return out.sort(compareEntries)
}

/** 能否把这一项排到 container 中：会话不能在最外层，文件夹见 canMoveFolder */
export function canPlace(tree: Tree, kind: 'folder' | 'session', id: string, container: string | null): boolean {
  if (kind === 'folder') return canMoveFolder(tree, id, container)
  return container !== null && tree.folders.some((f) => f.id === container)
}

/**
 * 拖动排序：把文件夹或会话移到 container 中，排在 beforeKey（entryKey）那一项之前，null 为最后。
 * 同一文件夹中的文件夹和会话一起按新顺序编号；「未分类」始终在最后（排在它之前即排到最后）。
 */
export function placeEntry(
  kind: 'folder' | 'session',
  id: string,
  container: string | null,
  beforeKey: string | null
): boolean {
  if (!canPlace(get().tree, kind, id, container)) return false
  const self = entryKey({ kind, id })
  updateTree((t) => {
    let moving: TreeEntry | undefined
    if (kind === 'folder') {
      const f = t.folders.find((x) => x.id === id)
      if (f) moving = { kind: 'folder', item: { ...f, parentId: container } }
    } else {
      const m = t.sessions.find((x) => x.id === id)
      if (m && container !== null) moving = { kind: 'session', item: { ...m, folderId: container } }
    }
    if (!moving) return t
    const list = childEntries(t, container).filter(
      (e) => entryKey(e) !== self && !(e.kind === 'folder' && e.item.id === UNCATEGORIZED_ID)
    )
    const i = beforeKey ? list.findIndex((e) => entryKey(e) === beforeKey) : -1
    list.splice(i < 0 ? list.length : i, 0, moving)
    const order = new Map(list.map((e, k) => [entryKey(e), k]))
    return {
      ...t,
      folders: t.folders.map((f) => {
        const k = order.get(`f:${f.id}`)
        if (k === undefined) return f
        return { ...f, parentId: kind === 'folder' && f.id === id ? container : f.parentId, order: k }
      }),
      sessions: t.sessions.map((m) => {
        const k = order.get(`s:${m.id}`)
        if (k === undefined) return m
        return { ...m, folderId: kind === 'session' && m.id === id && container ? container : m.folderId, order: k }
      })
    }
  })
  if (container) expandFolder(container)
  return true
}

// =====================================================================
// 会话内容
// =====================================================================
function updateSession(id: string, fn: (s: SessionData) => SessionData): void {
  const cur = get().sessions[id]
  if (!cur) return
  set((s) => ({ sessions: { ...s.sessions, [id]: fn(cur) } }))
}

function patchTurn(sessionId: string, turnId: string, fn: (m: Turn['model']) => Turn['model']): void {
  updateSession(sessionId, (s) => ({
    ...s,
    turns: s.turns.map((t) => (t.id === turnId ? { ...t, model: fn(t.model) } : t))
  }))
}

export function updateParams(sessionId: string, patch: Partial<ChatParams>): void {
  updateSession(sessionId, (s) => ({ ...s, params: { ...s.params, ...patch } }))
  saveSessionSoon(sessionId)
}

export function toggleTurn(sessionId: string, turnId: string): void {
  set((s) => {
    const cur = { ...(s.expanded[sessionId] ?? {}) }
    if (cur[turnId]) delete cur[turnId]
    else cur[turnId] = true
    return { expanded: { ...s.expanded, [sessionId]: cur } }
  })
}

/** 只展开这一轮，其余全部收起 */
export function showOnlyTurn(sessionId: string, turnId: string): void {
  set((st) => ({ expanded: { ...st.expanded, [sessionId]: { [turnId]: true } } }))
}

/** 修改某一轮回复的原始文本；之后的对话作为上下文传入的也是修改后的 */
export function setReplyText(sessionId: string, turnId: string, text: string): void {
  patchTurn(sessionId, turnId, (m) => ({ ...m, text }))
  saveSessionSoon(sessionId)
}

/** 显示或隐藏本会话展开轮次左侧的目录 */
export function setSessionToc(sessionId: string, show: boolean): void {
  updateSession(sessionId, (s) => {
    const { hideToc: _h, ...rest } = s
    return show ? rest : { ...rest, hideToc: true }
  })
  saveSessionSoon(sessionId)
}

/** 设置某一轮是否作为上下文传入 */
export function setTurnExcluded(sessionId: string, turnId: string, excluded: boolean): void {
  updateSession(sessionId, (s) => ({
    ...s,
    turns: s.turns.map((t) => {
      if (t.id !== turnId) return t
      const { excluded: _e, ...rest } = t
      return excluded ? { ...rest, excluded: true } : rest
    })
  }))
  saveSessionSoon(sessionId)
}

export function setAllTurns(sessionId: string, expand: boolean): void {
  const s = get().sessions[sessionId]
  if (!s) return
  const map: Record<string, boolean> = {}
  if (expand) for (const t of s.turns) map[t.id] = true
  set((st) => ({ expanded: { ...st.expanded, [sessionId]: map } }))
}

// =====================================================================
// 辅助窗口：在主会话右侧分屏显示另一个（或同一个）会话，只读，用于对照浏览。
// 打开与否、显示的会话和分屏比例保存在主会话中，各会话互不影响。
// =====================================================================
/** 当前标签页的辅助窗口中显示的会话（未打开时为 null） */
function visibleAux(): string | null {
  const { activeTab } = get().settings.ui
  const aux = activeTab ? get().sessions[activeTab]?.aux : undefined
  return aux?.open ? aux.sessionId : null
}

/** 辅助窗口不再显示的会话：没有在标签页中打开、也没有在生成的，从内存中释放 */
function releaseIfUnused(id: string): void {
  const { settings, streams, sessions } = get()
  if (!sessions[id] || settings.ui.openTabs.includes(id) || streams[id] || visibleAux() === id) return
  dropFromMemory(id)
}

/** 把辅助窗口中的会话加载到内存；已删除或无法读取的不加载（辅助窗口留空） */
async function loadAux(id: string): Promise<void> {
  if (get().sessions[id] || !get().tree.sessions.some((m) => m.id === id)) return
  const data = await api.loadSession(id).catch(() => null)
  if (!data || get().sessions[id] || !get().tree.sessions.some((m) => m.id === id)) return
  set((s) => ({ sessions: { ...s.sessions, [id]: normalizeSession(data, id, get().settings) } }))
  // 加载期间已切换到别处
  releaseIfUnused(id)
}

// 切换标签页、打开或关闭辅助窗口时：加载新显示的会话，释放不再显示的
let shownAux: string | null = null
useApp.subscribe(() => {
  if (AUX_WINDOW) return
  const next = visibleAux()
  if (next === shownAux) return
  const prev = shownAux
  shownAux = next
  if (prev) releaseIfUnused(prev)
  if (next) void loadAux(next)
})

/** 在主会话的辅助窗口中打开某个会话（可以是主会话自己） */
export function openAux(mainId: string, auxId: string): void {
  updateSession(mainId, (s) => ({
    ...s,
    aux: { ...s.aux, open: true, sessionId: auxId, ratio: s.aux?.ratio ?? AUX_RATIO.default }
  }))
  set((st) => ({ auxExpanded: { ...st.auxExpanded, [mainId]: {} } }))
  saveSessionSoon(mainId)
}

export function closeAux(mainId: string): void {
  if (AUX_WINDOW) return api.auxWindowAction({ type: 'close', mainId })
  updateSession(mainId, (s) => (s.aux ? { ...s, aux: { ...s.aux, open: false } } : s))
  saveSessionSoon(mainId)
}

/** 主会话区所占的宽度比例 */
export function setAuxRatio(mainId: string, ratio: number): void {
  const r = Math.round(Math.min(AUX_RATIO.max, Math.max(AUX_RATIO.min, ratio)) * 1000) / 1000
  updateSession(mainId, (s) => (s.aux ? { ...s, aux: { ...s.aux, ratio: r } } : s))
  saveSessionSoon(mainId)
}

/** 辅助窗口变为小窗（给出位置和大小）或回到分屏（null） */
export function setAuxFloat(mainId: string, rect: AuxRect | null): void {
  const r = rect && { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) }
  updateSession(mainId, (s) => (s.aux ? { ...s, aux: { ...s.aux, float: r } } : s))
  saveSessionSoon(mainId)
}

/** 辅助窗口中各轮的展开与收起，与主会话区分开 */
export function toggleAuxTurn(mainId: string, turnId: string): void {
  if (AUX_WINDOW) return api.auxWindowAction({ type: 'toggle', mainId, turnId })
  set((s) => {
    const cur = { ...(s.auxExpanded[mainId] ?? {}) }
    if (cur[turnId]) delete cur[turnId]
    else cur[turnId] = true
    return { auxExpanded: { ...s.auxExpanded, [mainId]: cur } }
  })
}

export function setAllAuxTurns(mainId: string, expand: boolean): void {
  if (AUX_WINDOW) return api.auxWindowAction({ type: 'expandAll', mainId, expand })
  const auxId = get().sessions[mainId]?.aux?.sessionId
  const s = auxId ? get().sessions[auxId] : undefined
  const map: Record<string, boolean> = {}
  if (expand && s) for (const t of s.turns) map[t.id] = true
  set((st) => ({ auxExpanded: { ...st.auxExpanded, [mainId]: map } }))
}

// ---------- 小窗（独立的系统窗口）：主窗口负责显示、隐藏和推送内容 ----------
/** 当前标签页的辅助窗口为小窗（或正从分屏拖出）时，小窗应显示的内容和位置 */
function auxWindowTarget(): { mainId: string; auxId: string; rect: AuxRect | null } | null {
  const { activeTab } = get().settings.ui
  const aux = activeTab ? get().sessions[activeTab]?.aux : undefined
  if (!activeTab || !aux?.open) return null
  if (aux.float) return { mainId: activeTab, auxId: aux.sessionId, rect: aux.float }
  if (get().auxWinDrag === activeTab) return { mainId: activeTab, auxId: aux.sessionId, rect: null }
  return null
}

const sameRect = (a: AuxRect | null, b: AuxRect | null): boolean =>
  !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

let winKey: string | null = null
let winRect: AuxRect | null = null
let winSent: Partial<AuxWindowData> = {}
let winTimer: ReturnType<typeof setTimeout> | undefined
let winPending: AuxWindowData | null = null

function sendAuxWindowData(): void {
  clearTimeout(winTimer)
  winTimer = undefined
  if (!winPending) return
  // 小窗只需外观和图表设置，不传 API Key
  const providers: Settings['providers'] = {}
  api.auxWindowData({ ...winPending, settings: { ...winPending.settings, providers } })
  winPending = null
}

function syncAuxWindow(): void {
  const t = auxWindowTarget()
  if (!t) {
    if (winKey) {
      api.auxWindowHide()
      winKey = null
      winRect = null
      winSent = {}
    }
    return
  }
  const key = `${t.mainId}|${t.auxId}`
  const st = get()
  const data: AuxWindowData = {
    mainId: t.mainId,
    auxId: t.auxId,
    settings: st.settings,
    meta: st.tree.sessions.find((m) => m.id === t.auxId) ?? null,
    session: st.sessions[t.auxId] ?? null,
    expanded: st.auxExpanded[t.mainId] ?? {},
    busy: !!st.streams[t.auxId]
  }
  const changed = (Object.keys(data) as (keyof AuxWindowData)[]).some((k) => data[k] !== winSent[k])
  if (changed) {
    winSent = data
    winPending = data
    // 换了会话立即推送；生成中的频繁更新合并后推送
    if (key !== winKey) sendAuxWindowData()
    else winTimer ??= setTimeout(sendAuxWindowData, 50)
  }
  if (t.rect && (key !== winKey || !sameRect(t.rect, winRect))) api.auxWindowShow(t.rect)
  winKey = key
  if (t.rect) winRect = t.rect
}
if (!AUX_WINDOW) useApp.subscribe(syncAuxWindow)

/** 小窗中的操作和拖动结果（由主进程转来） */
function handleAuxWindowAction(a: AuxWindowAction): void {
  switch (a.type) {
    case 'close':
      closeAux(a.mainId)
      break
    case 'toggle':
      toggleAuxTurn(a.mainId, a.turnId)
      break
    case 'expandAll':
      setAllAuxTurns(a.mainId, a.expand)
      break
    case 'bounds':
      setAuxFloat(a.mainId, a.rect)
      set({ auxWinDrag: null, auxDockHint: false })
      break
    case 'dock':
      setAuxFloat(a.mainId, null)
      set({ auxWinDrag: null, auxDockHint: false })
      break
    case 'hint':
      set({ auxDockHint: a.dock })
      break
    case 'compose':
      appendDraft(a.mainId, a.text)
      break
  }
}

/** 分屏的名字条拖出会话区：开始显示小窗（松开后由主进程告知结果） */
export function beginAuxWindowDrag(mainId: string): void {
  set({ auxWinDrag: mainId })
}

// ---------- 预览中的标签页 ----------
/** 预览中（斜体）的标签页连续显示超过该时间，转为固定的标签页（不把光标移到输入框） */
const PREVIEW_PIN_MS = 30_000
let previewTimer: { id: string; timer: ReturnType<typeof setTimeout> } | null = null
if (!AUX_WINDOW) {
  useApp.subscribe(() => {
    const { preview, settings } = get()
    const id = preview && settings.ui.activeTab === preview ? preview : null
    if ((previewTimer?.id ?? null) === id) return
    if (previewTimer) clearTimeout(previewTimer.timer)
    previewTimer = id
      ? {
          id,
          timer: setTimeout(() => {
            previewTimer = null
            if (get().preview === id && get().settings.ui.activeTab === id) pinTab(id)
          }, PREVIEW_PIN_MS)
        }
      : null
  })
}

export function deleteTurn(sessionId: string, turnId: string): void {
  const st = get().streams[sessionId]
  if (st?.turnId === turnId) return
  const files = get().sessions[sessionId]?.turns.find((t) => t.id === turnId)?.user.files
  updateSession(sessionId, (s) => ({ ...s, turns: s.turns.filter((t) => t.id !== turnId) }))
  saveSessionSoon(sessionId)
  // 这一轮提问附带的文件一起删除
  if (files?.length) {
    void api.deleteFiles(sessionId, files.map((f) => f.id)).catch(() => undefined)
  }
}

/** 作为上下文传入的轮次（end 之前；不作为上下文传入、没有完成回复的轮次除外） */
function contextTurns(s: SessionData, end: number): Turn[] {
  return s.turns
    .slice(0, end)
    .filter((t) => !t.excluded && (t.model.status === 'done' || t.model.status === 'stopped') && t.model.text.trim())
}

/** 错误信息，去掉主进程抛出的错误前面的「Error invoking remote method …」 */
export const errText = (e: unknown): string =>
  (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** 用原文件当前的内容替换保存的副本，并更新各轮次中的文件信息 */
async function adoptCurrentVersion(sessionId: string, file: Attachment): Promise<boolean> {
  let updated: Attachment
  try {
    updated = await api.updateFromSource(sessionId, file)
  } catch (e) {
    await alertDialog('无法重传', errText(e))
    return false
  }
  updateSession(sessionId, (s) => ({
    ...s,
    turns: s.turns.map((t) =>
      t.user.files?.some((f) => f.id === file.id)
        ? { ...t, user: { ...t.user, files: t.user.files.map((f) => (f.id === file.id ? updated : f)) } }
        : t
    )
  }))
  saveSessionSoon(sessionId, 0)
  return true
}

/**
 * 发送前检查上下文中的文件在厂商服务器上的副本是否已过期。过期时询问是否重传，
 * 并按原文件的情况（已修改、已删除、保存的副本丢失）逐个确认重传哪个版本。返回 false 表示取消发送。
 */
async function confirmExpiredFiles(sessionId: string, turns: Turn[]): Promise<boolean> {
  const s = get().sessions[sessionId]
  const provider = s && get().settings.providers[s.params.providerId]
  const files = turns.flatMap((t) => t.user.files ?? [])
  if (!provider || !files.length) return true
  let expired: ExpiredFile[]
  try {
    expired = await api.checkRemoteFiles(sessionId, provider, files)
  } catch {
    return true
  }
  if (!expired.length) return true
  const names = expired.map((f) => `「${f.name}」`).join('\n')
  const ok = await confirmDialog(
    '文件已过期',
    `之前对话中的以下文件在服务器上已过期：\n${names}\n\n继续这个对话需要重新上传，是否重传？`,
    { okText: '重传' }
  )
  if (!ok) return false
  for (const f of expired) {
    const file = files.find((x) => x.id === f.id)
    if (!file) continue
    if (f.stored) {
      if (f.source === 'modified') {
        const choice = await choiceDialog('文件已被修改', `「${f.name}」文件已被修改，重传哪个版本？`, [
          { label: '原始版本', value: 'original', primary: true },
          { label: '修改后的版本', value: 'modified' }
        ])
        if (!choice) return false
        if (choice === 'modified' && !(await adoptCurrentVersion(sessionId, file))) return false
      } else if (f.source === 'deleted') {
        const go = await confirmDialog(
          '文件已被删除',
          `「${f.name}」的原文件已被删除，将重传发送时保存的原始版本。`,
          { okText: '重传原始版本' }
        )
        if (!go) return false
      }
    } else if (f.source === 'same') {
      // 保存的副本丢失，但原文件没有变化：直接用原文件恢复
      if (!(await adoptCurrentVersion(sessionId, file))) return false
    } else if (f.source === 'modified') {
      const go = await confirmDialog(
        '文件已被修改',
        `「${f.name}」发送时保存的原始版本已丢失，原文件已被修改，只能重传修改后的版本。`,
        { okText: '重传修改后的版本' }
      )
      if (!go || !(await adoptCurrentVersion(sessionId, file))) return false
    } else {
      const go = await confirmDialog(
        '文件已被删除',
        `「${f.name}」的原文件已被删除，发送时保存的副本也已丢失，无法重传。是否不带这个文件继续？`,
        { okText: '不带此文件继续' }
      )
      if (!go) return false
    }
  }
  return true
}

/** 正在检查或复制文件、尚未开始生成的会话（防止重复发送） */
const sending = new Set<string>()

/** 发送提问（可附带文件）；成功开始时返回 true */
export async function sendMessage(sessionId: string, text: string, pending: PendingFile[] = []): Promise<boolean> {
  const s0 = get().sessions[sessionId]
  if (!s0 || get().streams[sessionId] || sending.has(sessionId)) return false
  if (!text.trim() && !pending.length) return false
  let files: Attachment[] = []
  sending.add(sessionId)
  try {
    if (!(await confirmExpiredFiles(sessionId, contextTurns(s0, s0.turns.length)))) return false
    if (pending.length) files = await api.importFiles(sessionId, pending)
  } catch (e) {
    await alertDialog('发送失败', errText(e))
    return false
  } finally {
    sending.delete(sessionId)
  }
  const s = get().sessions[sessionId]
  if (!s || get().streams[sessionId]) return false
  const now = Date.now()
  const turn: Turn = {
    id: newId(),
    user: { text, createdAt: now, ...(files.length ? { files } : {}) },
    model: { text: '', modelId: s.params.model, status: 'streaming' }
  }
  updateSession(sessionId, (x) => ({ ...x, turns: [...x.turns, turn] }))
  // 新一轮开始：之前的轮次全部收起，只展开当前轮
  showOnlyTurn(sessionId, turn.id)

  // 会话名保持「新会话」，不用提问自动命名
  touchMeta(sessionId, { updatedAt: now })
  recordParams(sessionId, s.params)
  saveSessionSoon(sessionId, 0)
  startStream(sessionId, turn.id)
  return true
}

/**
 * 重新生成某一轮的回复：上下文只带这一轮之前的对话（之后的对话保留，但不传入）。
 * text 为修改后的提问，不传则沿用原来的提问
 */
export async function regenerate(sessionId: string, turnId: string, text?: string): Promise<void> {
  const s0 = get().sessions[sessionId]
  if (!s0 || get().streams[sessionId] || sending.has(sessionId)) return
  const idx = s0.turns.findIndex((t) => t.id === turnId)
  if (idx < 0) return
  sending.add(sessionId)
  try {
    if (!(await confirmExpiredFiles(sessionId, [...contextTurns(s0, idx), s0.turns[idx]]))) return
  } finally {
    sending.delete(sessionId)
  }
  const s = get().sessions[sessionId]
  if (!s || get().streams[sessionId] || !s.turns.some((t) => t.id === turnId)) return
  if (text !== undefined) {
    updateSession(sessionId, (x) => ({
      ...x,
      turns: x.turns.map((t) => (t.id === turnId ? { ...t, user: { ...t.user, text } } : t))
    }))
  }
  patchTurn(sessionId, turnId, () => ({ text: '', modelId: s.params.model, status: 'streaming' }))
  showOnlyTurn(sessionId, turnId)
  touchMeta(sessionId, { updatedAt: Date.now() })
  startStream(sessionId, turnId)
}

export function stopGeneration(sessionId: string): void {
  const st = get().streams[sessionId]
  if (st) void api.chatAbort(st.requestId)
}

/** 提问及其附带的文件 */
const userItem = (t: Turn): ChatHistoryItem =>
  t.user.files?.length ? { role: 'user', text: t.user.text, files: t.user.files } : { role: 'user', text: t.user.text }

function startStream(sessionId: string, turnId: string): void {
  const { settings } = get()
  const s = get().sessions[sessionId]
  const idx = s.turns.findIndex((t) => t.id === turnId)
  const history: ChatHistoryItem[] = []
  for (const t of contextTurns(s, idx)) {
    history.push(userItem(t), { role: 'model', text: t.model.text, toolCalls: t.model.toolCalls })
  }
  history.push(userItem(s.turns[idx]))

  const provider = settings.providers[s.params.providerId]
  const prompt = settings.systemPrompts.find((p) => p.id === s.params.systemPromptId)
  const requestId = newId()
  const info: StreamInfo = { requestId, sessionId, turnId }
  requests.set(requestId, info)
  set((st) => ({ streams: { ...st.streams, [sessionId]: info } }))
  // 生成中的会话不随预览自动关闭
  pinTab(sessionId)

  if (!provider) {
    handleChatEvent({ requestId, type: 'error', message: PROVIDER_DELETED })
    return
  }
  api
    .chatStart({ requestId, sessionId, provider, params: s.params, systemInstruction: prompt?.content ?? null, history })
    .catch((e) => handleChatEvent({ requestId, type: 'error', message: (e as Error).message }))
}

// ---------- 流式事件处理（requestAnimationFrame 合并更新） ----------
const requests = new Map<string, StreamInfo>()
const deltaBuf = new Map<string, { text: string; thought: string }>()
let rafId = 0

function flushDeltas(): void {
  cancelAnimationFrame(rafId)
  rafId = 0
  for (const [requestId, d] of deltaBuf) {
    const info = requests.get(requestId)
    if (!info) continue
    patchTurn(info.sessionId, info.turnId, (m) => ({
      ...m,
      text: m.text + d.text,
      thoughts: d.thought ? (m.thoughts ?? '') + d.thought : m.thoughts
    }))
  }
  deltaBuf.clear()
}

function finishRequest(requestId: string, fn: (m: Turn['model']) => Turn['model']): void {
  flushDeltas()
  const info = requests.get(requestId)
  if (!info) return
  requests.delete(requestId)
  patchTurn(info.sessionId, info.turnId, (m) => ({ ...fn(m), finishedAt: Date.now() }))
  set((st) => {
    const streams = { ...st.streams }
    if (streams[info.sessionId]?.requestId === requestId) delete streams[info.sessionId]
    return { streams }
  })
  touchMeta(info.sessionId, { updatedAt: Date.now() })
  if (get().tree.sessions.some((m) => m.id === info.sessionId)) {
    saveSessionSoon(info.sessionId, 0)
  }
  // 标签已关闭的会话在保存后从内存释放
  if (!get().settings.ui.openTabs.includes(info.sessionId)) {
    const data = get().sessions[info.sessionId]
    if (data) void api.saveSession(data).catch(() => undefined)
    set((st) => {
      const sessions = { ...st.sessions }
      delete sessions[info.sessionId]
      return { sessions }
    })
  }
}

function handleChatEvent(e: ChatEvent): void {
  if (!requests.has(e.requestId)) return
  if (e.type === 'delta') {
    const { image } = e
    const info = requests.get(e.requestId)
    if (image && info) patchTurn(info.sessionId, info.turnId, (m) => ({ ...m, images: [...(m.images ?? []), image] }))
    if (!e.text && !e.thought) return
    const d = deltaBuf.get(e.requestId) ?? { text: '', thought: '' }
    d.text += e.text ?? ''
    d.thought += e.thought ?? ''
    deltaBuf.set(e.requestId, d)
    if (!rafId) rafId = requestAnimationFrame(flushDeltas)
  } else if (e.type === 'done') {
    finishRequest(e.requestId, (m) => ({
      ...m,
      status: e.aborted ? 'stopped' : 'done',
      usage: e.usage ?? m.usage,
      sources: e.sources?.length ? e.sources : m.sources,
      toolCalls: e.toolCalls,
      finishReason: e.finishReason
    }))
  } else {
    finishRequest(e.requestId, (m) => ({ ...m, status: 'error', error: e.message, errorCode: e.code }))
  }
}

// =====================================================================
// 选择器
// =====================================================================
export const enabledModels = (settings: Settings, providerId: string): ModelInfo[] =>
  (settings.providers[providerId]?.models ?? []).filter((m) => m.enabled)
