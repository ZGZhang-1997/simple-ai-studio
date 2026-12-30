import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, session, shell } from 'electron'
import { promises as fs } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import type { MainDiagramKind } from '@shared/diagrams'
import type { BackupFile } from '@shared/backup'
import { isZipSession, type ZipSource } from '@shared/chatImport'
import { defaultSettings, normalizeTree, TAB_BAR_REM } from '@shared/defaults'
import { macLightsPosition } from '@shared/platform'
import type {
  Attachment,
  ChatEvent,
  ChatRequest,
  OAuthLoginMode,
  PendingFile,
  ProviderConfig,
  SessionData,
  Settings,
  ThemeMode,
  Tree
} from '@shared/types'
import { testNetwork } from './network'
import { oauthClient, oauthStatuses } from './oauth'
import { checkUpdate, downloadUpdate, installUpdate } from './updater'
import { createPreview, renderDiagram } from './render'
import { getProvider, streamChat } from './providers'
import { RequestError } from './providers/http'
import { expiredDeepSeekFiles } from './providers/deepseek'
import * as files from './files'
import * as storage from './storage'
import { readZip } from './zip'

const activeRequests = new Map<string, { controller: AbortController; providerId: string }>()
let lastSaveDir = ''
let appliedProxy = ''

export async function applyProxy(settings: Pick<Settings, 'proxy'>): Promise<void> {
  const { mode, url } = settings.proxy
  appliedProxy = JSON.stringify(settings.proxy)
  if (mode === 'direct') await session.defaultSession.setProxy({ mode: 'direct' })
  else if (mode === 'custom' && url.trim()) {
    await session.defaultSession.setProxy({ proxyRules: url.trim(), proxyBypassRules: '<local>' })
  } else await session.defaultSession.setProxy({ mode: 'system' })
  await session.defaultSession.closeAllConnections()
}

/** 系统窗口按钮（最小化/最大化/关闭）叠加在标签栏右侧：背景透明，高度与标签栏一致（减去 1px 底边线） */
export function titleBarOverlay(fontSize: number, dark: boolean): Electron.TitleBarOverlayOptions {
  return {
    color: '#00000000',
    symbolColor: dark ? '#d3d5d9' : '#1f2023',
    height: Math.round(TAB_BAR_REM * fontSize) - 1
  }
}

function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/ERR_PROXY_CONNECTION_FAILED/.test(msg)) return `代理连接失败，请检查 设置 → 网络环境。(${msg})`
  if (
    /ERR_CONNECTION_(TIMED_OUT|RESET|CLOSED|REFUSED)|ERR_TIMED_OUT|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(
      msg
    )
  ) {
    return `网络连接失败，请检查网络或代理设置。(${msg})`
  }
  return msg
}

export function registerIpc(): void {
  ipcMain.handle('update:check', () => checkUpdate())
  ipcMain.handle('update:download', (e) => downloadUpdate(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('update:install', (e) => installUpdate(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('state:get', async () => ({
    settings: await storage.loadSettings(),
    tree: await storage.loadTree(),
    logins: await oauthStatuses(),
    dataDir: storage.getDataDir(),
    version: app.getVersion()
  }))

  ipcMain.handle('settings:save', async (_e, settings: Settings) => {
    const keysSaved = await storage.saveSettings(settings)
    if (JSON.stringify(settings.proxy) !== appliedProxy) await applyProxy(settings)
    return keysSaved
  })
  ipcMain.handle('tree:save', (_e, tree: Tree) => storage.saveTree(tree))
  ipcMain.handle('session:load', (_e, id: string) => storage.loadSession(id))
  ipcMain.handle('session:save', (_e, data: SessionData) => storage.saveSession(data))
  ipcMain.handle('session:delete', (_e, id: string) => storage.deleteSession(id))

  ipcMain.handle('chat:start', (e, req: ChatRequest) => {
    const sender = e.sender
    const controller = new AbortController()
    activeRequests.set(req.requestId, { controller, providerId: req.provider.id })
    const emit = (ev: ChatEvent): void => {
      if (!sender.isDestroyed()) sender.send('chat:event', ev)
    }
    void (async () => {
      try {
        await streamChat(req, emit, controller.signal)
      } catch (err) {
        if (controller.signal.aborted) emit({ requestId: req.requestId, type: 'done', aborted: true })
        else {
          const code = err instanceof RequestError ? err.code : undefined
          emit({ requestId: req.requestId, type: 'error', message: friendlyError(err), code })
        }
      } finally {
        activeRequests.delete(req.requestId)
      }
    })()
  })
  ipcMain.handle('chat:abort', (_e, requestId: string) => {
    activeRequests.get(requestId)?.controller.abort()
  })

  ipcMain.handle('oauth:login', async (_e, id: string, mode: OAuthLoginMode) => {
    try {
      return await oauthClient(id).login(mode)
    } catch (err) {
      throw new Error(friendlyError(err))
    }
  })
  ipcMain.handle('oauth:cancel', (_e, id: string) => oauthClient(id).cancel())
  ipcMain.handle('oauth:logout', (_e, id: string) => {
    // 退出后不再使用套餐：停止正在进行的请求
    for (const r of activeRequests.values()) if (r.providerId === id) r.controller.abort()
    return oauthClient(id).logout()
  })

  ipcMain.handle('provider:listModels', async (_e, p: ProviderConfig) => {
    try {
      return await getProvider(p).listModels(p)
    } catch (err) {
      throw new Error(friendlyError(err))
    }
  })
  ipcMain.handle('provider:test', async (_e, p: ProviderConfig, model: string) => {
    try {
      return await getProvider(p).test(p, model)
    } catch (err) {
      throw new Error(friendlyError(err))
    }
  })

  ipcMain.handle('network:test', async (_e, proxy: Settings['proxy']) => {
    // 设置是延迟写盘的，先确保测试的是界面上当前的代理
    if (JSON.stringify(proxy) !== appliedProxy) await applyProxy({ proxy })
    return testNetwork()
  })

  ipcMain.handle('render:diagram', (_e, kind: MainDiagramKind, code: string) => renderDiagram(kind, code))
  ipcMain.handle('render:htmlPreview', (_e, html: string) => createPreview(html))

  // 图表（Vega-Lite）引用的在线数据：经主进程获取，使用程序的代理设置
  ipcMain.handle('net:fetchText', async (_e, url: string) => {
    if (!/^https?:\/\//i.test(url)) throw new Error('只支持 http(s) 地址')
    const res = await net.fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
    const text = await res.text()
    if (text.length > 20 * 1024 * 1024) throw new Error('数据太大')
    return text
  })

  ipcMain.handle('files:pick', (e, dir: unknown) =>
    files.pickFiles(BrowserWindow.fromWebContents(e.sender), typeof dir === 'string' ? dir : undefined)
  )
  ipcMain.handle('files:addDropped', (_e, paths: unknown) => {
    if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string' && p)) throw new Error('文件路径无效')
    return files.addDroppedFiles(paths.slice(0, 200))
  })
  ipcMain.handle('files:import', (_e, sessionId: string, pending: PendingFile[]) =>
    files.importFiles(sessionId, pending)
  )
  ipcMain.handle('files:delete', (_e, sessionId: string, ids: string[]) => files.deleteFiles(sessionId, ids))
  ipcMain.handle('files:copySession', (_e, from: string, to: string) => files.copySessionFiles(from, to))
  ipcMain.handle('files:openPicked', (_e, path: string) => files.openPicked(path))
  ipcMain.handle('files:open', (_e, sessionId: string, id: string, name: string) => files.openFile(sessionId, id, name))
  // 目前只有 DeepSeek 的文件会过期（其他厂商每次以内嵌数据发送）
  ipcMain.handle('files:checkRemote', async (_e, sessionId: string, provider: ProviderConfig, list: Attachment[]) => {
    if (provider.id !== 'deepseek') return []
    const expired = await expiredDeepSeekFiles(sessionId, provider, list)
    return Promise.all(
      expired.map(async (f) => ({ id: f.id, name: f.name, ...(await files.localState(sessionId, f)) }))
    )
  })
  ipcMain.handle('files:updateFromSource', (_e, sessionId: string, file: Attachment) =>
    files.updateFromSource(sessionId, file)
  )

  ipcMain.handle('file:saveImage', async (e, name: string, variants: { ext: string; data: string }[]) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!variants.length) return null
    const safeName = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 100) || 'image'
    const dir = lastSaveDir || app.getPath('downloads')
    const { canceled, filePath } = await dialog.showSaveDialog(win!, {
      title: '保存图片',
      defaultPath: join(dir, `${safeName}.${variants[0].ext}`),
      filters: variants.map((v) => ({ name: v.ext.toUpperCase(), extensions: [v.ext] }))
    })
    if (canceled || !filePath) return null
    const ext = extname(filePath).slice(1).toLowerCase().replace(/^jpg$/, 'jpeg')
    const chosen = variants.find((v) => v.ext === ext)
    // 文件名没有写对应的扩展名时，按第一个格式保存并补上扩展名
    const out = chosen ? filePath : `${filePath}.${variants[0].ext}`
    await fs.writeFile(out, Buffer.from((chosen ?? variants[0]).data, 'base64'))
    lastSaveDir = dirname(out)
    return out
  })

  ipcMain.handle('theme:set', (_e, mode: ThemeMode) => {
    nativeTheme.themeSource = mode
  })
  ipcMain.handle('titlebar:set', (e, opts: { fontSize: number; dark: boolean }) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    // macOS：红黄绿按钮随字号（第一行的高度）重新上下居中
    if (process.platform === 'darwin') win?.setWindowButtonPosition(macLightsPosition(opts.fontSize))
    else win?.setTitleBarOverlay(titleBarOverlay(opts.fontSize, opts.dark))
  })
  ipcMain.handle('data:open', () => shell.openPath(storage.getDataDir()))
  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) return shell.openExternal(url)
  })

  ipcMain.handle('data:export', async (e, selected: Tree) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const stamp = new Date().toISOString().slice(0, 10)
    const { canceled, filePath } = await dialog.showSaveDialog(win!, {
      title: '导出备份',
      defaultPath: `Simple-AI-Studio-备份-${stamp}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (canceled || !filePath) return null
    const settings = await storage.loadSettings()
    // 备份文件不包含 API Key，也不包含界面布局等只与本机有关的内容
    for (const p of Object.values(settings.providers)) p.apiKey = ''
    settings.recentParams = []
    settings.ui = defaultSettings().ui
    const sessions: SessionData[] = []
    for (const { id } of selected.sessions) {
      const s = await storage.loadSession(id)
      if (s) sessions.push(s)
    }
    const found = new Set(sessions.map((s) => s.id))
    const tree: Tree = {
      folders: selected.folders,
      sessions: selected.sessions.filter((s) => found.has(s.id)),
      trash: []
    }
    const backup: BackupFile = {
      format: 'simple-ai-studio-backup',
      exportedAt: new Date().toISOString(),
      settings,
      tree,
      sessions
    }
    await fs.writeFile(filePath, JSON.stringify(backup), 'utf8')
    return { missing: selected.sessions.length - sessions.length }
  })

  // 从其他程序导入会话：选择导出的文件，读出内容交给渲染进程解析
  ipcMain.handle('import:pickMarkdown', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
      title: '选择 .md 文件',
      filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }],
      properties: ['openFile', 'multiSelections']
    })
    if (canceled || !filePaths.length) return null
    return Promise.all(filePaths.map(async (p) => ({ name: basename(p), text: await fs.readFile(p, 'utf8') })))
  })

  ipcMain.handle('import:pickZip', async (e, source: ZipSource) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
      title: '选择 .zip 文件',
      filters: [{ name: 'Zip', extensions: ['zip'] }],
      properties: ['openFile']
    })
    if (canceled || !filePaths[0]) return null
    // 只读会话文件：其他文件中有账号信息（DeepSeek 的 user.json）、可能有 API Key（Chatbox 的 settings.json）
    const entries = readZip(await fs.readFile(filePaths[0]), (n) => isZipSession(source, n))
    const files: Record<string, string> = {}
    for (const [name, data] of entries) files[name] = data.toString('utf8')
    return { name: basename(filePaths[0]), files }
  })

  ipcMain.handle('data:pickBackup', async (e): Promise<BackupFile | null> => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, {
      title: '选择备份文件',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    })
    if (canceled || !filePaths[0]) return null
    const text = await fs.readFile(filePaths[0], 'utf8')
    let backup: BackupFile | undefined
    try {
      backup = JSON.parse(text)
    } catch {
      // 不是 JSON，按下面的格式不对处理
    }
    if (backup?.format !== 'simple-ai-studio-backup') {
      throw new Error(`「${basename(filePaths[0])}」不是有效的 Simple AI Studio 备份文件`)
    }
    const sessions = Array.isArray(backup.sessions) ? backup.sessions : []
    return { ...backup, tree: normalizeTree(backup.tree), sessions: sessions.filter((s) => typeof s?.id === 'string') }
  })
}
