// ---------- 目录树 ----------
export const UNCATEGORIZED_ID = 'uncategorized'
export const UNCATEGORIZED_NAME = '未分类'
export const DEFAULT_SESSION_TITLE = '新会话'
export const TEMP_SESSION_TITLE = '临时会话'

export interface Folder {
  id: string
  name: string
  /** null 表示位于根层级 */
  parentId: string | null
  createdAt: number
}

export interface SessionMeta {
  id: string
  title: string
  folderId: string
  createdAt: number
  updatedAt: number
  /** 临时会话：关闭标签页时移入回收站；从回收站还原后变为普通会话 */
  temporary?: boolean
}

/** 回收站中的一项：一次删除操作对应一项（文件夹连同其子文件夹和会话作为整体） */
export interface TrashItem {
  id: string
  kind: 'session' | 'folder'
  name: string
  deletedAt: number
  /** 删除时的上级文件夹链（从直接上级到最外层），还原时若上级已不存在则据此重建 */
  ancestors: Folder[]
  /** 被删除的文件夹（kind 为 folder 时第一个是被删除的文件夹本身） */
  folders: Folder[]
  /** 被删除的会话元数据；会话内容仍保留在 sessions/<id>.json，彻底删除时才移除 */
  sessions: SessionMeta[]
}

export interface Tree {
  folders: Folder[]
  sessions: SessionMeta[]
  trash: TrashItem[]
}

// ---------- 会话 ----------
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high'
export type ReasoningEffort = 'none' | 'low' | 'high' | 'max'

export interface ChatParams {
  providerId: string
  model: string
  systemPromptId: string | null
  /** 以下数值参数为 null 时不传给 API，使用模型默认值 */
  temperature: number | null
  topP: number | null
  topK: number | null
  maxOutputTokens: number | null
  presencePenalty: number | null
  frequencyPenalty: number | null
  seed: number | null
  /** Gemini 2.5 系列：思考预算（-1 动态，0 关闭）；null 不传 */
  thinkingBudget: number | null
  /** Gemini 3 系列：思考等级；null 不传。与 thinkingBudget 同时设置时只发送思考等级 */
  thinkingLevel: ThinkingLevel | null
  /** DeepSeek：思考强度（none 关闭思考）；null 不传 */
  reasoningEffort: ReasoningEffort | null
  includeThoughts: boolean
  googleSearch: boolean
  urlContext: boolean
  stopSequences: string[]
}

/** 调用参数中与具体模型厂商相关的部分 */
export type ModelParams = Omit<ChatParams, 'providerId' | 'model' | 'systemPromptId'>

export interface Usage {
  promptTokens?: number
  outputTokens?: number
  thoughtsTokens?: number
  totalTokens?: number
}

export interface Source {
  title: string
  uri: string
}

export type ReplyStatus = 'streaming' | 'done' | 'stopped' | 'error'

export interface Turn {
  id: string
  user: { text: string; createdAt: number }
  model: {
    text: string
    thoughts?: string
    modelId: string
    status: ReplyStatus
    error?: string
    usage?: Usage
    sources?: Source[]
    finishReason?: string
    finishedAt?: number
  }
}

/** sessions/<id>.json 的内容（标题、所在文件夹等元数据保存在 tree.json） */
export interface SessionData {
  id: string
  params: ChatParams
  turns: Turn[]
}

// ---------- 设置 ----------
export interface ModelInfo {
  id: string
  name: string
  enabled: boolean
  /** 手动添加的模型 */
  custom?: boolean
}

export interface ProviderConfig {
  id: string
  name: string
  apiKey: string
  baseUrl: string
  models: ModelInfo[]
  /** 新会话使用该厂商的模型时的默认调用参数 */
  params: ModelParams
}

export interface SystemPrompt {
  id: string
  name: string
  content: string
}

export type ThemeMode = 'light' | 'dark' | 'system'
export type ProxyMode = 'system' | 'direct' | 'custom'
/** 回收站保存时间 */
export type TrashRetention = '1w' | '1m' | '3m' | '6m' | '1y' | 'never'

export interface Settings {
  providers: Record<string, ProviderConfig>
  proxy: { mode: ProxyMode; url: string }
  systemPrompts: SystemPrompt[]
  /** 新会话的默认模型和系统提示词；调用参数取自对应厂商的 params */
  newSession: Pick<ChatParams, 'providerId' | 'model' | 'systemPromptId'>
  appearance: { theme: ThemeMode; fontSize: number }
  trash: { retention: TrashRetention }
  ui: {
    openTabs: string[]
    activeTab: string | null
    sidebarWidth: number
    collapsedFolders: string[]
  }
}

// ---------- IPC ----------
export interface InitialState {
  settings: Settings
  tree: Tree
  dataDir: string
  version: string
}

export interface ChatHistoryItem {
  role: 'user' | 'model'
  text: string
}

export interface ChatRequest {
  requestId: string
  provider: ProviderConfig
  params: ChatParams
  systemInstruction: string | null
  history: ChatHistoryItem[]
}

export type ChatEvent =
  | { requestId: string; type: 'delta'; text?: string; thought?: string }
  | {
      requestId: string
      type: 'done'
      usage?: Usage
      sources?: Source[]
      finishReason?: string
      aborted?: boolean
    }
  | { requestId: string; type: 'error'; message: string }

export interface RemoteModel {
  id: string
  name: string
}

export interface Api {
  getInitialState(): Promise<InitialState>
  /** 返回 false 表示有 API Key 加密失败、未能保存（其余设置已保存） */
  saveSettings(settings: Settings): Promise<boolean>
  saveTree(tree: Tree): Promise<void>
  loadSession(id: string): Promise<SessionData | null>
  saveSession(data: SessionData): Promise<void>
  deleteSession(id: string): Promise<void>
  chatStart(req: ChatRequest): Promise<void>
  chatAbort(requestId: string): Promise<void>
  onChatEvent(cb: (e: ChatEvent) => void): () => void
  listModels(provider: ProviderConfig): Promise<RemoteModel[]>
  testProvider(provider: ProviderConfig, model: string): Promise<string>
  setNativeTheme(mode: ThemeMode): Promise<void>
  /** 更新窗口右上角系统按钮的高度与颜色，使其与标签栏对齐 */
  setTitleBar(opts: { fontSize: number; dark: boolean }): Promise<void>
  openDataDir(): Promise<void>
  exportBackup(): Promise<string | null>
  importBackup(): Promise<boolean>
  openExternal(url: string): Promise<void>
  /** 窗口关闭前调用：渲染进程在回调中保存所有未写盘的数据 */
  onFlushRequest(cb: () => Promise<void>): void
}
