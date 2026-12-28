import { app, BrowserWindow, ipcMain, nativeTheme, screen, shell } from 'electron'
import { join } from 'node:path'
import type { AuxRect, AuxWindowAction, AuxWindowData, AuxWindowDrag } from '@shared/types'
import { AUX_MIN as MIN, resizeRect } from '@shared/auxWindow'
import { IS_MAC, platformArgs } from './platform'

/**
 * 辅助窗口的小窗：独立的系统窗口（主窗口的子窗口），可在整个屏幕上移动。
 * 只负责显示：内容由主窗口推送，其中的操作转给主窗口执行；同一时间只显示当前标签页的辅助窗口。
 * 移动和调整大小由渲染进程按鼠标的屏幕坐标驱动（不用系统的拖动，避免拖到屏幕边缘时触发贴靠）。
 */
/** 鼠标离会话区右边界小于该距离时松开，回到分屏 */
const DOCK_ZONE = 24

let mainWin: BrowserWindow | null = null
let auxWin: BrowserWindow | null = null
let allowClose = false
let lastData: AuxWindowData | null = null
/** 当前小窗属于哪个主会话（操作和拖动结果据此转给主窗口） */
let currentMain = ''
/** 会话区在主窗口内容区中的位置 */
let dockArea: AuxRect | null = null
let docking = false
let moved = false
/** 在小窗中拖动时，按下鼠标时小窗的位置和大小 */
let dragStart: AuxRect | null = null
/**
 * 最近一次设置的位置和大小。系统缩放（如 125%）下 getBounds 与设置的值有一两个像素的出入，
 * 拿它再设置会使窗口越变越大，所以拖动和保存都以这里记下的为准
 */
let placed: AuxRect | null = null

function place(w: BrowserWindow, r: AuxRect): void {
  placed = fromBounds(toBounds(r))
  w.setBounds(toBounds(r))
}

const toMain = (a: AuxWindowAction): void => {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('auxwin:action', a)
}

function createAuxWindow(): BrowserWindow {
  const win = new BrowserWindow({
    parent: mainWin ?? undefined,
    show: false,
    frame: false,
    skipTaskbar: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    minWidth: MIN.w,
    minHeight: MIN.h,
    width: 420,
    height: 480,
    title: 'Simple AI Studio - 辅助窗口',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1c1f' : '#ffffff',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      additionalArguments: platformArgs,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })
  if (!IS_MAC) win.removeMenu()
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) {
      e.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    }
  })
  // Alt+F4 等关闭小窗：等同于点 ×（关闭辅助窗口），窗口本身留着下次使用
  win.on('close', (e) => {
    if (allowClose) return
    e.preventDefault()
    toMain({ type: 'close', mainId: currentMain })
  })
  // 拖动系统边框调整大小（小窗自己的拖动条由渲染进程处理）
  win.on('resized', () => {
    // 拖动中由 auxwin:drag 处理，结束时一并告知
    if (!win.isVisible() || moved) return
    placed = fromBounds(win.getBounds())
    toMain({ type: 'bounds', mainId: currentMain, rect: placed })
  })
  win.on('closed', () => {
    if (auxWin === win) auxWin = null
  })
  const query = { auxWindow: '1' }
  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${new URLSearchParams(query)}`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { query })
  }
  return win
}

const getAuxWindow = (): BrowserWindow => (auxWin && !auxWin.isDestroyed() ? auxWin : (auxWin = createAuxWindow()))

/** 保证小窗在某个显示器的工作区内（显示器变化、旧数据等） */
function fitToScreen(r: AuxRect): AuxRect {
  const w = Math.max(MIN.w, Math.round(r.w))
  const h = Math.max(MIN.h, Math.round(r.h))
  const { workArea: a } = screen.getDisplayMatching({ x: Math.round(r.x), y: Math.round(r.y), width: w, height: h })
  const width = Math.min(w, a.width)
  const height = Math.min(h, a.height)
  return {
    x: Math.min(Math.max(Math.round(r.x), a.x), a.x + a.width - width),
    y: Math.min(Math.max(Math.round(r.y), a.y), a.y + a.height - height),
    w: width,
    h: height
  }
}

const toBounds = (r: AuxRect): Electron.Rectangle => ({
  x: Math.round(r.x),
  y: Math.round(r.y),
  width: Math.max(MIN.w, Math.round(r.w)),
  height: Math.max(MIN.h, Math.round(r.h))
})

/** 鼠标是否位于会话区右边界（屏幕坐标） */
function cursorAtDock(c: { x: number; y: number }): boolean {
  if (!mainWin || mainWin.isDestroyed() || !dockArea || mainWin.isMinimized()) return false
  const cb = mainWin.getContentBounds()
  const right = cb.x + dockArea.x + dockArea.w
  const top = cb.y + dockArea.y
  return c.x >= right - DOCK_ZONE && c.x <= right + DOCK_ZONE && c.y >= top && c.y <= top + dockArea.h
}

function setDocking(on: boolean): void {
  if (on === docking) return
  docking = on
  auxWin?.setOpacity(on ? 0.55 : 1)
  toMain({ type: 'hint', mainId: currentMain, dock: on })
}

export function setupAuxWindow(win: BrowserWindow): void {
  mainWin = win
  // 预先创建（隐藏），第一次拖出小窗时不必等待加载
  win.once('ready-to-show', () => setTimeout(() => getAuxWindow(), 1500))

  ipcMain.on('auxwin:show', (_e, rect: AuxRect) => {
    const w = getAuxWindow()
    place(w, fitToScreen(rect))
    if (!w.isVisible()) w.showInactive()
  })
  ipcMain.on('auxwin:hide', () => {
    setDocking(false)
    if (auxWin?.isVisible()) auxWin.hide()
  })
  ipcMain.on('auxwin:data', (_e, data: AuxWindowData) => {
    lastData = data
    currentMain = data.mainId
    if (auxWin && !auxWin.isDestroyed()) auxWin.webContents.send('auxwin:data', data)
  })
  ipcMain.handle('auxwin:getData', () => lastData)
  ipcMain.on('auxwin:dockArea', (_e, rect: AuxRect) => {
    dockArea = rect
  })
  ipcMain.on('auxwin:action', (_e, a: AuxWindowAction) => {
    toMain(a)
    // 文字放到了主窗口的发送框中，接着在那里输入
    if (a.type === 'compose') mainWin?.focus()
  })
  ipcMain.on('auxwin:drag', (_e, d: AuxWindowDrag) => {
    currentMain = d.mainId
    const w = getAuxWindow()
    const rect = d.rect ?? (d.delta && dragRect(w, d.delta, d.resize))
    if (d.phase === 'move' && rect) {
      moved = true
      place(w, rect)
      // 从分屏拖出时第一次显示；不抢焦点，以免中断主窗口中的拖动
      if (!w.isVisible()) w.showInactive()
      if (!d.resize) setDocking(cursorAtDock(d.cursor ?? screen.getCursorScreenPoint()))
      return
    }
    dragStart = null
    // 结束：没有移动过的（只是点了一下）不处理
    if (!moved) return
    moved = false
    if (docking) {
      setDocking(false)
      toMain({ type: 'dock', mainId: d.mainId })
    } else {
      toMain({ type: 'bounds', mainId: d.mainId, rect: placed ?? fromBounds(w.getBounds()) })
    }
  })
}

const fromBounds = (b: Electron.Rectangle): AuxRect => ({ x: b.x, y: b.y, w: b.width, h: b.height })

/** 在小窗中拖动名字条或调整大小：按下鼠标时的位置加上鼠标移动的距离 */
function dragRect(w: BrowserWindow, delta: { x: number; y: number }, resize?: AuxWindowDrag['resize']): AuxRect {
  const s = (dragStart ??= placed ?? fromBounds(w.getBounds()))
  return resize ? resizeRect(s, resize, delta.x, delta.y) : { ...s, x: s.x + delta.x, y: s.y + delta.y }
}

/** 主窗口关闭前调用：允许小窗随之关闭 */
export function destroyAuxWindow(): void {
  allowClose = true
  if (auxWin && !auxWin.isDestroyed()) auxWin.destroy()
  auxWin = null
}

/** 主窗口（不是小窗） */
export const getMainWindow = (): BrowserWindow | null => (mainWin && !mainWin.isDestroyed() ? mainWin : null)
