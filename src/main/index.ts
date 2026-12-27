import { app, BrowserWindow, ipcMain, nativeTheme, screen, shell } from 'electron'
import { join } from 'node:path'
import { destroyAuxWindow, getMainWindow, setupAuxWindow } from './auxWindow'
import { applyProxy, registerIpc, titleBarOverlay } from './ipc'
import { handlePreviewProtocol, PREVIEW_SCHEME, registerPreviewScheme } from './render'
import { destroyPlantuml } from './render/plantuml'
import { setupPaths } from './paths'
import { setupMacMenu } from './macMenu'
import { finishPreviousUpdate } from './updater'
import { IS_MAC, platformArgs } from './platform'
import { macLightsPosition } from '../shared/platform'
import * as storage from './storage'

const APP_NAME = 'Simple AI Studio'

interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized?: boolean
}
const windowStatePath = (): string => join(storage.getDataDir(), 'window.json')

async function loadWindowState(): Promise<WindowState> {
  const s = await storage.readJson<WindowState>(windowStatePath())
  const fallback = { width: 1280, height: 820 }
  if (!s) return fallback
  // 确保窗口仍位于某个显示器内
  if (s.x !== undefined && s.y !== undefined) {
    const visible = screen
      .getAllDisplays()
      .some(
        ({ workArea: a }) =>
          s.x! < a.x + a.width && s.x! + s.width > a.x && s.y! < a.y + a.height && s.y! + s.height > a.y
      )
    if (!visible) return { ...fallback, maximized: s.maximized }
  }
  return s
}

async function createWindow(): Promise<void> {
  const state = await loadWindowState()
  const settings = await storage.loadSettings()
  nativeTheme.themeSource = settings.appearance.theme
  await applyProxy(settings)

  const win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 760,
    minHeight: 480,
    show: false,
    title: APP_NAME,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1c1f' : '#ffffff',
    autoHideMenuBar: true,
    // 隐藏系统标题栏。Windows：系统窗口按钮叠加到标签栏所在的一行；
    // macOS：红黄绿按钮在窗口左上角，与标签栏同一行（页面为它们让出位置）
    titleBarStyle: 'hidden',
    ...(IS_MAC
      ? { trafficLightPosition: macLightsPosition(settings.appearance.fontSize) }
      : { titleBarOverlay: titleBarOverlay(settings.appearance.fontSize, nativeTheme.shouldUseDarkColors) }),
    // 打包后使用 exe 自带图标；开发模式下指定图标文件
    ...(app.isPackaged ? {} : { icon: join(__dirname, '../../build/icon.png') }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      additionalArguments: platformArgs,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })
  // Windows 不显示菜单栏（macOS 的菜单在屏幕顶部，由 setupMacMenu 设置）
  if (!IS_MAC) {
    win.setMenuBarVisibility(false)
    win.removeMenu()
  }
  setupAuxWindow(win)
  // 隐藏的渲染窗口随主窗口关闭，否则程序不会退出
  win.on('closed', destroyPlantuml)
  // 全屏时 macOS 隐藏红黄绿按钮，页面不再为它们让出位置
  win.on('enter-full-screen', () => win.webContents.send('win:fullscreen', true))
  win.on('leave-full-screen', () => win.webContents.send('win:fullscreen', false))
  if (state.maximized) win.maximize()
  // 非整数缩放（如 125%）下系统返回的尺寸与设定值有取整误差，若每次都保存会逐次累加，
  // 因此记录启动后的实际尺寸：用户没有调整过大小时，关闭时仍保存原来的数值
  let shownBounds = win.getNormalBounds()
  win.once('ready-to-show', () => {
    win.show()
    shownBounds = win.getNormalBounds()
  })

  // 所有外部链接用系统浏览器打开
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // HTML 预览中点击链接：在系统浏览器打开，不在预览框里跳转
  win.webContents.on('will-frame-navigate', (e) => {
    if (e.isMainFrame || e.frame?.parent !== win.webContents.mainFrame) return
    if (e.url.startsWith(`${PREVIEW_SCHEME}:`)) return
    e.preventDefault()
    if (/^https?:\/\//i.test(e.url)) void shell.openExternal(e.url)
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) {
      e.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    }
  })

  // 开发模式下 F12 打开开发者工具（正式版不响应）
  if (!app.isPackaged) {
    win.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools()
    })
  }

  // 关闭前先让渲染进程把尚未写盘的数据保存完，再真正关闭（最多等待 3 秒）
  let flushed = false
  win.on('close', (e) => {
    if (flushed) return
    e.preventDefault()
    const b = win.getNormalBounds()
    if (b.width === shownBounds.width && b.height === shownBounds.height) {
      b.width = state.width
      b.height = state.height
    }
    const finish = async (): Promise<void> => {
      if (flushed) return
      flushed = true
      destroyAuxWindow()
      await storage.writeJsonAtomic(windowStatePath(), { ...b, maximized: win.isMaximized() }).catch(() => undefined)
      if (!win.isDestroyed()) win.close()
    }
    ipcMain.once('app:flushed', () => void finish())
    setTimeout(() => void finish(), 3000)
    win.webContents.send('app:flush')
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    await win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    await win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

if (!setupPaths()) {
  app.exit(1)
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = getMainWindow()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  registerPreviewScheme()
  app.whenReady().then(async () => {
    handlePreviewProtocol()
    await storage.initStorage()
    registerIpc()
    setupMacMenu()
    await createWindow()
    void finishPreviousUpdate(getMainWindow())
  })

  app.on('window-all-closed', () => app.quit())
}
