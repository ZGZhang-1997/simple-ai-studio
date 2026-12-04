import { randomUUID } from 'node:crypto'
import type { Worker } from 'node:worker_threads'
import { net, protocol } from 'electron'
import plantumlEncoder from 'plantuml-encoder'
import type { MainDiagramKind, RenderResult } from '@shared/diagrams'
import createWorker from './worker?nodeWorker'
import type { RenderJob } from './worker'

// ---------- 后台渲染线程 ----------
const JOB_TIMEOUT = 90_000
let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (r: RenderResult) => void; timer: NodeJS.Timeout }>()

function failAll(error: string): void {
  for (const [id, p] of pending) {
    clearTimeout(p.timer)
    p.resolve({ ok: false, error })
    pending.delete(id)
  }
}

function getWorker(): Worker {
  if (worker) return worker
  const w = createWorker({})
  w.on('message', ({ id, result }: { id: number; result: RenderResult }) => {
    const p = pending.get(id)
    if (!p) return
    clearTimeout(p.timer)
    pending.delete(id)
    p.resolve(result)
  })
  w.on('error', (e: unknown) => {
    if (worker === w) worker = null
    failAll(`渲染出错：${e instanceof Error ? e.message : String(e)}`)
  })
  w.on('exit', () => {
    if (worker === w) worker = null
    failAll('渲染线程已退出')
  })
  w.unref()
  worker = w
  return w
}

function renderInWorker(kind: RenderJob['kind'], code: string): Promise<RenderResult> {
  return new Promise((resolve) => {
    const id = nextId++
    const timer = setTimeout(() => {
      // 超时（例如代码里有死循环）：结束线程，下次渲染时重新创建
      pending.delete(id)
      resolve({ ok: false, error: `渲染超时（${JOB_TIMEOUT / 1000} 秒）` })
      const w = worker
      worker = null
      void w?.terminate()
    }, JOB_TIMEOUT)
    pending.set(id, { resolve, timer })
    getWorker().postMessage({ id, kind, code } satisfies RenderJob)
  })
}

// ---------- PlantUML（在线服务） ----------
async function plantuml(code: string, server: string): Promise<RenderResult> {
  const base = server.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(base)) return { ok: false, error: 'PlantUML 服务器地址无效' }
  const signal = AbortSignal.timeout(20_000)
  const encoded = plantumlEncoder.encode(code)
  // 代码很长时 URL 会超出限制（官方服务器约 8000 字符），改用 POST（自己部署的 PlantUML Server 支持）
  const long = encoded.length > 7000
  const res = long
    ? await net.fetch(`${base}/svg`, { method: 'POST', body: code, headers: { 'Content-Type': 'text/plain' }, signal })
    : await net.fetch(`${base}/svg/${encoded}`, { signal })
  const diagramError = res.headers.get('x-plantuml-diagram-error')
  if (diagramError) {
    const line = res.headers.get('x-plantuml-diagram-error-line')
    return { ok: false, error: line ? `第 ${line} 行：${diagramError}` : diagramError }
  }
  const svg = res.ok ? await res.text() : ''
  if (!/<svg[\s>]/.test(svg)) {
    if (long) return { ok: false, error: '图表代码太长，PlantUML 服务器无法处理。可以在设置中改用自己部署的 PlantUML Server。' }
    return { ok: false, error: res.ok ? 'PlantUML 服务器没有返回图片' : `PlantUML 服务器返回 ${res.status}` }
  }
  return { ok: true, svg }
}

export async function renderDiagram(kind: MainDiagramKind, code: string, plantumlServer: string): Promise<RenderResult> {
  try {
    if (kind === 'plantuml') return await plantuml(code, plantumlServer)
    return await renderInWorker(kind, code)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

// ---------- HTML 预览：独立的 sas-preview:// 来源，不受程序自身 CSP 限制，也接触不到程序接口 ----------
export const PREVIEW_SCHEME = 'sas-preview'
const previews = new Map<string, string>()

export function registerPreviewScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: PREVIEW_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
  ])
}

export function handlePreviewProtocol(): void {
  protocol.handle(PREVIEW_SCHEME, (req) => {
    const id = new URL(req.url).pathname.slice(1)
    const html = previews.get(id)
    if (html === undefined) return new Response('预览已失效，请重新打开会话', { status: 404 })
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        // 即使 iframe 没有设置 sandbox，也强制按沙箱运行（不同源，不能访问程序）
        'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-modals'
      }
    })
  })
}

export function createPreview(html: string): string {
  const id = randomUUID()
  previews.set(id, html)
  // 只保留最近的 200 个
  if (previews.size > 200) previews.delete(previews.keys().next().value!)
  return `${PREVIEW_SCHEME}://html/${id}`
}
