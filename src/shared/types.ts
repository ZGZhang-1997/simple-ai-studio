import type { ResizeDir } from './auxWindow'
import type { BackupFile } from './backup'
import type { ZipSource } from './chatImport'
import type { MainDiagramKind, RenderResult } from './diagrams'
import type { AppMenuCommand } from './platform'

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
  /** 在同级中的位置（拖动排序或新建时设置）；没有的（刚移入的）排在前面 */
  order?: number
}

export interface SessionMeta {
  id: string
  title: string
  folderId: string
  createdAt: number
  updatedAt: number
  /** 拖动排序后在同一文件夹的会话中的位置；没有的（新建或刚移入的）排在前面 */
  order?: number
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
export type ThinkingLevel = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** 每个会话的模型和设置。各厂商的设置互不影响，切换厂商时都保留 */
export interface ChatParams {
  providerId: string
  model: string
  systemPromptId: string | null
  /** Gemini：思考等级；null 表示模型默认（不传） */
  thinkingLevel: ThinkingLevel | null
  /** Gemini 工具 */
  codeExecution: boolean
  googleSearch: boolean
  urlContext: boolean
  /** DeepSeek：思考等级（reasoning.effort）；null 表示模型默认（不传） */
  deepseekEffort: ThinkingLevel | null
  /** DeepSeek 工具 */
  webSearch: boolean
  readUrl: boolean
  /** Claude：思考等级（effort）；null 表示模型默认（不传） */
  claudeEffort: ThinkingLevel | null
  /** Claude 工具 */
  claudeSearch: boolean
  claudeFetch: boolean
  claudeCode: boolean
  /** GPT：思考等级（reasoning.effort）；null 表示模型默认（不传） */
  gptEffort: ThinkingLevel | null
  /** GPT 工具 */
  gptSearch: boolean
  gptCode: boolean
  /** OpenAI(OAuth)：思考等级和工具 */
  openaiEffort: ThinkingLevel | null
  openaiSearch: boolean
  /** Kimi：思考等级和工具 */
  kimiEffort: ThinkingLevel | null
  kimiSearch: boolean
  /** MiniMax：思考等级和工具 */
  minimaxEffort: ThinkingLevel | null
  minimaxSearch: boolean
  /** GLM：思考等级和工具 */
  glmEffort: ThinkingLevel | null
  glmSearch: boolean
  /** Qwen：思考等级和工具 */
  qwenEffort: ThinkingLevel | null
  qwenSearch: boolean
  qwenFetch: boolean
  qwenCode: boolean
  /** Grok：思考等级和工具 */
  grokEffort: ThinkingLevel | null
  grokSearch: boolean
  grokXSearch: boolean
  grokCode: boolean
  /** 自定义厂商（共用）：思考等级 */
  customEffort: ThinkingLevel | null
}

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

/** 回复中的图片（如代码执行生成的图表），data 为 base64 */
export interface ReplyImage {
  mimeType: string
  data: string
}

export type ReplyStatus = 'streaming' | 'done' | 'stopped' | 'error'

/** 文件类别，见 attachments.ts */
export type AttachmentKind = 'text' | 'image' | 'pdf' | 'office' | 'audio' | 'video'

/** 随提问发送的文件，保存在 data/files/<会话 ID>/<id> */
export interface Attachment {
  /** 保存的文件名（随机 ID + 扩展名） */
  id: string
  /** 原文件名 */
  name: string
  mimeType: string
  size: number
  kind: AttachmentKind
  /** 原文件的路径（重传时检查原文件是否被修改或删除）；1.6.0 之前发送的文件没有 */
  source?: string
  /** 发送时内容的 SHA-256 */
  sha256?: string
}

/**
 * 在厂商服务器上已过期、需要重传的文件，及其本地状态：
 *  - stored：发送时保存的副本是否还在
 *  - source：原文件与发送时相比 same 未变、modified 已修改、deleted 已删除、unknown 无从比较
 */
export interface ExpiredFile {
  id: string
  name: string
  stored: boolean
  source: 'same' | 'modified' | 'deleted' | 'unknown'
}

/** 已选择、尚未发送的文件 */
export interface PendingFile {
  path: string
  name: string
  mimeType: string
  size: number
  kind: AttachmentKind
}

export interface Turn {
  id: string
  user: { text: string; createdAt: number; files?: Attachment[] }
  /** 不作为上下文传入：之后的轮次发送时忽略这一轮的提问和回复，只作记录 */
  excluded?: boolean
  model: {
    text: string
    thoughts?: string
    modelId: string
    status: ReplyStatus
    error?: string
    /** 接口返回的错误代码 */
    errorCode?: string
    usage?: Usage
    sources?: Source[]
    images?: ReplyImage[]
    /** DeepSeek 服务端工具的调用记录，后续轮次原样回传，模型才能继续看到读过的网页 */
    toolCalls?: unknown
    finishReason?: string
    finishedAt?: number
  }
}

/** sessions/<id>.json 的内容（标题、所在文件夹等元数据保存在 tree.json） */
export interface SessionData {
  id: string
  params: ChatParams
  turns: Turn[]
  /** 隐藏展开轮次左侧的目录（默认显示） */
  hideToc?: boolean
  /** 辅助窗口的状态（各会话分别保存） */
  aux?: AuxState
}

/** 辅助窗口：在主会话右侧分屏显示的会话，只读，用于对照浏览 */
export interface AuxState {
  open: boolean
  /** 辅助窗口中的会话（可以是主会话自己） */
  sessionId: string
  /** 分屏时主会话区所占的宽度比例 */
  ratio: number
  /** 小窗（独立的系统窗口，可在整个屏幕上移动）的位置和大小，屏幕坐标；没有时为分屏 */
  float?: AuxRect | null
}

/** 主窗口推送给小窗的内容：小窗只显示，不保存任何数据 */
export interface AuxWindowData {
  mainId: string
  auxId: string
  /** 外观、图表等设置（不含 API Key） */
  settings: Settings
  /** 辅助窗口中会话的目录信息；已删除时为 null */
  meta: SessionMeta | null
  session: SessionData | null
  /** 辅助窗口中展开的轮次 */
  expanded: Record<string, boolean>
  /** 该会话正在生成 */
  busy: boolean
}

/** 小窗中的操作（转给主窗口执行），以及主进程告诉主窗口的拖动结果 */
export type AuxWindowAction =
  | { type: 'close'; mainId: string }
  | { type: 'toggle'; mainId: string; turnId: string }
  | { type: 'expandAll'; mainId: string; expand: boolean }
  /** 把选中的文字放到主会话的发送框 */
  | { type: 'compose'; mainId: string; text: string }
  /** 小窗移动或调整大小结束 */
  | { type: 'bounds'; mainId: string; rect: AuxRect }
  /** 拖到会话区右边界松开：回到分屏 */
  | { type: 'dock'; mainId: string }
  /** 拖动中是否位于会话区右边界（显示分屏预览） */
  | { type: 'hint'; mainId: string; dock: boolean }

/**
 * 拖动或调整小窗：move 时给出新的位置和大小（从分屏拖出时），
 * 或鼠标相对按下时移动的距离（在小窗中拖动时，由主进程按小窗原来的位置计算）；end 时结束
 */
export interface AuxWindowDrag {
  mainId: string
  phase: 'move' | 'end'
  rect?: AuxRect
  delta?: { x: number; y: number }
  /** 移动时鼠标的屏幕坐标（判断是否拖到了会话区右边界） */
  cursor?: { x: number; y: number }
  /** 拖动的是哪条边或哪个角（调整大小，不判断是否回到分屏） */
  resize?: ResizeDir
}

export interface AuxRect {
  x: number
  y: number
  w: number
  h: number
}

// ---------- 设置 ----------
export interface ModelInfo {
  id: string
  name: string
  enabled: boolean
  /** 手动添加的模型 */
  custom?: boolean
  /** 用户写的备注 */
  note?: string
}

/** 自定义厂商的接口格式，见 providers.ts 中的 PROTOCOLS */
export type Protocol = 'chat' | 'responses' | 'anthropic' | 'gemini'

export interface ProviderConfig {
  id: string
  name: string
  apiKey: string
  baseUrl: string
  models: ModelInfo[]
  /** 只有自定义厂商有：协议格式和创建时间 */
  protocol?: Protocol
  createdAt?: number
}

/** 用 OAuth 登录的厂商的登录状态；令牌只在主进程中 */
export interface OAuthStatus {
  /** none：尚未登录；ok：已登录；expired：登录已失效，需要重新登录 */
  state: 'none' | 'ok' | 'expired'
  /** 账号的邮箱或名称；退出登录后为上次登录的 */
  account?: string
  /** 已登录时：是否允许使用套餐 */
  plan?: boolean
}

/** 登录的方式：saved 登录上次的账号（没有时为新账号）；other 其他账号；consent 重新询问是否允许使用套餐 */
export type OAuthLoginMode = 'saved' | 'other' | 'consent'

export interface OAuthLoginResult {
  status: OAuthStatus
  /** 第一次登录并允许使用套餐：需要说明 */
  first: boolean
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

export interface RecentParams {
  sessionId: string
  params: ChatParams
}

export interface Settings {
  providers: Record<string, ProviderConfig>
  proxy: { mode: ProxyMode; url: string }
  systemPrompts: SystemPrompt[]
  /** 上一次关闭的会话页面的模型和设置；还没有 recentParams 记录时新会话沿用 */
  lastParams: ChatParams
  /** 最近发送过文字的会话及发送时的模型和设置，最近的在前，每个会话一项 */
  recentParams: RecentParams[]
  /** 新会话的默认提示词；null 表示未指定，沿用 lastParams 中的 */
  defaultPromptId: string | null
  appearance: { theme: ThemeMode; fontSize: number }
  /** 用大模型生成会话名：模型（providerId 为空时用该会话的模型）和系统提示词 */
  titleGen: { providerId: string; model: string; prompt: string }
  trash: { retention: TrashRetention }
  ui: {
    openTabs: string[]
    activeTab: string | null
    sidebarWidth: number
    /** 侧边栏收起为一列图标 */
    sidebarCollapsed: boolean
    /** 回复左侧目录的宽度（px） */
    tocWidth: number
    collapsedFolders: string[]
    /** 左侧「最近」栏：最近正式打开的会话，新的在前 */
    recentSessions: string[]
    /** 「最近」栏是否收起 */
    recentCollapsed: boolean
    /** 上次选择要发送的文件时所在的文件夹（下次打开选择窗口时显示） */
    fileDialogDir: string
    /** 已在 设置 → 关于 中看过的新版本号（不再显示提示红点） */
    seenUpdate: string
  }
}

// ---------- IPC ----------
export interface InitialState {
  settings: Settings
  tree: Tree
  /** 用 OAuth 登录的各厂商的登录状态 */
  logins: Record<string, OAuthStatus>
  dataDir: string
  version: string
}

export interface ChatHistoryItem {
  role: 'user' | 'model'
  text: string
  /** 提问附带的文件 */
  files?: Attachment[]
  toolCalls?: unknown
}

export interface ChatRequest {
  requestId: string
  /** 附带的文件保存在该会话的文件夹中 */
  sessionId: string
  provider: ProviderConfig
  params: ChatParams
  systemInstruction: string | null
  history: ChatHistoryItem[]
}

export type ChatEvent =
  | { requestId: string; type: 'delta'; text?: string; thought?: string; image?: ReplyImage }
  | {
      requestId: string
      type: 'done'
      usage?: Usage
      sources?: Source[]
      toolCalls?: unknown
      finishReason?: string
      aborted?: boolean
    }
  | { requestId: string; type: 'error'; message: string; code?: string }

export interface RemoteModel {
  id: string
  name: string
}

/** 出口 IP 和国家代码 */
export type NetworkExit = { ok: true; ip: string; country: string } | { ok: false; error: string }

/** 检查更新的结果 */
export type UpdateCheck =
  | { status: 'latest'; version: string }
  /** hasAsset：本系统的安装包已上传；size：安装包大小；downloaded：上次未下载完的字节数；
   *  blocker：不能自动替换的原因（空字符串表示可以） */
  | {
      status: 'available'
      version: string
      page: string
      hasAsset: boolean
      size: number
      downloaded: number
      blocker: string
    }
  | { status: 'error'; error: string }

export interface UpdateProgress {
  phase: 'download' | 'extract'
  received: number
  total: number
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
  /** 在系统浏览器中登录，完成后返回；用户取消时返回 null */
  oauthLogin(id: string, mode: OAuthLoginMode): Promise<OAuthLoginResult | null>
  /** 不再等待浏览器中的登录 */
  oauthCancel(id: string): Promise<void>
  /** 退出登录；返回 false 表示没能通知厂商撤销授权 */
  oauthLogout(id: string): Promise<boolean>
  /** 使用中登录状态改变（如已失效） */
  onOAuthStatus(cb: (id: string, status: OAuthStatus) => void): void
  /** 用给定的代理设置查询出口 IP 和地区 */
  testNetwork(proxy: Settings['proxy']): Promise<NetworkExit>
  setNativeTheme(mode: ThemeMode): Promise<void>
  /** 更新窗口右上角系统按钮的高度与颜色，使其与标签栏对齐 */
  setTitleBar(opts: { fontSize: number; dark: boolean }): Promise<void>
  openDataDir(): Promise<void>
  /** 选择保存位置，把 tree 中的会话和设置写入备份文件；missing 为内容缺失、没有导出的会话数，取消时返回 null */
  exportBackup(tree: Tree): Promise<{ missing: number } | null>
  /** 选择备份文件并读出内容；取消时返回 null */
  pickBackup(): Promise<BackupFile | null>
  /** 复制会话中随提问发送的文件（没有时不做任何事） */
  copySessionFiles(from: string, to: string): Promise<void>
  /** 选择要导入的会话文件（.md，可多选）；取消时返回 null */
  pickImportMarkdown(): Promise<{ name: string; text: string }[] | null>
  /** 选择要导入的 .zip 文件，返回其中的会话文件（路径 → 内容）；取消时返回 null */
  pickImportZip(source: ZipSource): Promise<{ name: string; files: Record<string, string> } | null>
  openExternal(url: string): Promise<void>
  /** 在主进程渲染图表（后台线程或在线服务） */
  renderDiagram(kind: MainDiagramKind, code: string): Promise<RenderResult>
  /** 生成 HTML 预览的地址（sas-preview://，在沙箱中运行） */
  htmlPreview(html: string): Promise<string>
  /** 获取在线数据（图表引用的数据文件） */
  fetchText(url: string): Promise<string>
  /** 弹出保存对话框保存图片；variants 是可选的格式（base64），返回保存的路径，取消时返回 null */
  saveImage(name: string, variants: { ext: string; data: string }[]): Promise<string | null>
  /** 选择要发送的文件；不支持或过大的文件在 errors 中说明 */
  /** dir：打开时显示的文件夹；返回的 dir 为选择的文件所在的文件夹（取消时为 null） */
  pickFiles(dir?: string): Promise<{ files: PendingFile[]; errors: string[]; dir: string | null }>
  /** 检查从程序外拖入的文件 */
  addDroppedFiles(paths: string[]): Promise<{ files: PendingFile[]; errors: string[] }>
  /** 拖入的文件在本机上的路径（不是本机文件时为空字符串） */
  pathForFile(file: File): string
  /** 把选择的文件复制到会话的文件夹，返回保存后的文件信息 */
  importFiles(sessionId: string, files: PendingFile[]): Promise<Attachment[]>
  deleteFiles(sessionId: string, ids: string[]): Promise<void>
  /** 用系统默认程序打开选好、尚未发送的文件（发送前预览） */
  openPickedFile(path: string): Promise<void>
  /** 用系统默认程序打开已发送的文件 */
  openFile(sessionId: string, id: string, name: string): Promise<void>
  /** 检查之前发送的文件在厂商服务器上的副本是否已过期，返回需要重传的文件 */
  checkRemoteFiles(sessionId: string, provider: ProviderConfig, files: Attachment[]): Promise<ExpiredFile[]>
  /** 用原文件当前的内容替换保存的副本，返回更新后的文件信息 */
  updateFromSource(sessionId: string, file: Attachment): Promise<Attachment>
  // ---------- 辅助窗口的小窗（独立的系统窗口） ----------
  /** 主窗口：在给定位置显示小窗 */
  auxWindowShow(rect: AuxRect): void
  auxWindowHide(): void
  /** 主窗口：推送小窗要显示的内容 */
  auxWindowData(data: AuxWindowData): void
  /** 主窗口：会话区在窗口中的位置（判断小窗是否拖到了会话区右边界） */
  auxWindowDockArea(rect: AuxRect): void
  /** 主窗口或小窗：拖动、调整小窗 */
  auxWindowDrag(drag: AuxWindowDrag): void
  /** 主窗口：小窗中的操作和拖动结果 */
  onAuxWindowAction(cb: (a: AuxWindowAction) => void): void
  /** 小窗：取得当前内容并接收之后的更新 */
  auxWindowGetData(): Promise<AuxWindowData | null>
  onAuxWindowData(cb: (d: AuxWindowData) => void): () => void
  /** 小窗：把操作转给主窗口 */
  auxWindowAction(a: AuxWindowAction): void
  /** 窗口关闭前调用：渲染进程在回调中保存所有未写盘的数据 */
  onFlushRequest(cb: () => Promise<void>): void
  /** 页面按哪个系统显示：'darwin' 为 macOS */
  platform: string
  /** 窗口进入或退出全屏 */
  onFullScreen(cb: (full: boolean) => void): () => void
  /** 接收应用菜单发来的命令（如 macOS 菜单中的「设置…」） */
  onAppMenu(cb: (cmd: AppMenuCommand) => void): () => void
  // ---------- 程序更新 ----------
  /** 从 GitHub Release 检查新版本 */
  checkUpdate(): Promise<UpdateCheck>
  /** 下载并解压检查到的新版本（未下载完的从中断处继续），进度通过 onUpdateProgress 接收；
   *  失败时 downloaded 为已保留的字节数 */
  downloadUpdate(): Promise<{ ok: true } | { ok: false; error: string; downloaded: number }>
  onUpdateProgress(cb: (p: UpdateProgress) => void): () => void
  /** 关闭程序、替换为新版本后重新打开；不能替换时返回原因 */
  installUpdate(): Promise<string>
}
