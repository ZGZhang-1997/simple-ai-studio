// PlantUML：引擎需要网页环境，在隐藏窗口中运行。它有自己的进程，复杂的图不会卡住界面，超时可以直接结束
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import type { RenderResult } from '@shared/diagrams'

const TIMEOUT = 30_000
/** 一段时间不用时关闭窗口，释放内存 */
const IDLE = 120_000

let win: BrowserWindow | null = null
let ready: Promise<void> | null = null
let idle: NodeJS.Timeout | undefined

export function destroyPlantuml(): void {
  clearTimeout(idle)
  if (win && !win.isDestroyed()) win.destroy()
  win = null
  ready = null
}

function open(): BrowserWindow {
  if (win && !win.isDestroyed()) return win
  win = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  ready =
    !app.isPackaged && process.env['ELECTRON_RENDERER_URL']
      ? win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/plantuml.html`)
      : win.loadFile(join(__dirname, '../renderer/plantuml.html'))
  return win
}

async function render(code: string): Promise<RenderResult> {
  clearTimeout(idle)
  const w = open()
  let fail!: (error: string) => void
  const failed = new Promise<RenderResult>((resolve) => (fail = (error) => resolve({ ok: false, error })))
  const timer = setTimeout(() => fail(`渲染超时（${TIMEOUT / 1000} 秒）`), TIMEOUT)
  const gone = (): void => fail('渲染进程意外退出')
  w.webContents.on('render-process-gone', gone)
  const work = async (): Promise<RenderResult> => {
    await ready
    return w.webContents.executeJavaScript(`renderPlantuml(${JSON.stringify(code)})`) as Promise<RenderResult>
  }
  let finished = false
  try {
    const job = work().then((r) => ((finished = true), r))
    return await Promise.race([job, failed])
  } finally {
    clearTimeout(timer)
    if (!w.isDestroyed()) w.webContents.off('render-process-gone', gone)
    // 没有正常结束的，关闭窗口，下次重新打开
    if (finished) idle = setTimeout(destroyPlantuml, IDLE)
    else destroyPlantuml()
  }
}

let queue: Promise<unknown> = Promise.resolve()

/** 逐个渲染，超时从开始渲染时算起 */
export function renderPlantuml(code: string): Promise<RenderResult> {
  const job = queue.then(() => render(code))
  queue = job.catch(() => undefined)
  return job
}
