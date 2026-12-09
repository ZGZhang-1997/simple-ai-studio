import type { DiagramKind, RenderResult } from '@shared/diagrams'
import { useApp } from '../store/appStore'

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// ---------- Mermaid ----------
let mermaidP: Promise<typeof import('mermaid').default> | null = null
let mermaidSeq = 0

async function mermaid(code: string): Promise<RenderResult> {
  mermaidP ??= import('mermaid').then(({ default: m }) => {
    m.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'default',
      // 不使用 HTML 标签（foreignObject），图片才能转成 PNG
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      suppressErrorRendering: true,
      fontFamily: '"Segoe UI", "Microsoft YaHei", -apple-system, "PingFang SC", sans-serif'
    })
    return m
  })
  const m = await mermaidP
  const id = `mermaid-${++mermaidSeq}`
  try {
    const { svg } = await m.render(id, code)
    return { ok: true, svg }
  } finally {
    document.getElementById(id)?.remove()
    document.getElementById(`d${id}`)?.remove()
  }
}

// ---------- Vega-Lite ----------
async function vegaLite(code: string): Promise<RenderResult> {
  let spec: unknown
  try {
    spec = JSON.parse(code)
  } catch (e) {
    return { ok: false, error: `JSON 格式错误：${errorText(e)}` }
  }
  const [vega, vl, { expressionInterpreter }] = await Promise.all([
    import('vega'),
    import('vega-lite'),
    import('vega-interpreter')
  ])
  // 相对路径（如 data/cars.json）按 vega-datasets 解析；数据经主进程获取（程序自身不能直接联网）
  const base = vega.loader({ baseURL: 'https://cdn.jsdelivr.net/npm/vega-datasets@2/' })
  const loader = Object.assign(Object.create(base) as typeof base, {
    async load(uri: string, options?: unknown) {
      const { href } = await base.sanitize(uri, options as never)
      return window.api.fetchText(href)
    }
  })
  const compiled = vl.compile(spec as import('vega-lite').TopLevelSpec).spec
  // ast + 解释器：不使用 eval，符合程序的内容安全策略
  const view = new vega.View(vega.parse(compiled, undefined, { ast: true }), {
    renderer: 'none',
    loader,
    expr: expressionInterpreter
  } as ConstructorParameters<typeof vega.View>[1])
  try {
    await view.runAsync()
    return { ok: true, svg: await view.toSVG() }
  } finally {
    view.finalize()
  }
}

/** 给 SVG 补上明确的宽高（用 viewBox），否则作为图片显示时大小不确定 */
function fixSvgSize(svg: string): string {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const el = doc.documentElement
  if (el.nodeName !== 'svg' || doc.querySelector('parsererror')) return svg
  const vb = el.getAttribute('viewBox')?.split(/[\s,]+/).map(Number)
  const w = el.getAttribute('width')
  const h = el.getAttribute('height')
  if (!el.getAttribute('xmlns')) el.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    if (!w || w.endsWith('%')) el.setAttribute('width', String(vb[2]))
    if (!h || h.endsWith('%')) el.setAttribute('height', String(vb[3]))
    el.style.removeProperty('max-width')
  }
  return new XMLSerializer().serializeToString(el)
}

const cache = new Map<string, Promise<RenderResult>>()
/** 已完成的渲染结果，重新显示时直接使用，避免闪烁 */
const resolved = new Map<string, RenderResult>()

const cacheKey = (kind: DiagramKind, code: string): string =>
  `${kind}\n${kind === 'plantuml' ? JSON.stringify(useApp.getState().settings.diagrams) : ''}\n${code}`

export const peekDiagram = (kind: DiagramKind, code: string): RenderResult | null =>
  resolved.get(cacheKey(kind, code)) ?? null

async function renderUncached(kind: DiagramKind, code: string): Promise<RenderResult> {
  switch (kind) {
    case 'mermaid':
      return mermaid(code)
    case 'vegalite':
      return vegaLite(code)
    case 'svg':
      return { ok: true, svg: code.trim() }
    case 'html':
      return { ok: false, error: 'HTML 使用预览框显示' }
    case 'plantuml': {
      const { plantumlOnline, plantumlServer } = useApp.getState().settings.diagrams
      if (!plantumlOnline) return { ok: false, error: 'PlantUML 在线渲染已关闭（设置 → 外观 → 图表渲染）' }
      return window.api.renderDiagram(kind, code, plantumlServer)
    }
    default:
      return window.api.renderDiagram(kind, code, '')
  }
}

/** 把图表代码渲染成 SVG；相同的代码只渲染一次 */
export function renderDiagram(kind: DiagramKind, code: string): Promise<RenderResult> {
  const key = cacheKey(kind, code)
  let p = cache.get(key)
  if (!p) {
    p = renderUncached(kind, code)
      .then((r): RenderResult => (r.ok ? { ok: true, svg: fixSvgSize(r.svg) } : r))
      .catch((e: unknown): RenderResult => ({ ok: false, error: errorText(e) }))
    cache.set(key, p)
    // 失败的结果不长期保留（例如网络问题），下次重新渲染
    void p.then((r) => {
      if (r.ok) resolved.set(key, r)
      else setTimeout(() => cache.get(key) === p && cache.delete(key), 3000)
      if (resolved.size > 300) resolved.delete(resolved.keys().next().value!)
    })
    if (cache.size > 300) cache.delete(cache.keys().next().value!)
  }
  return p
}

const previewCache = new Map<string, Promise<string>>()

/** HTML 预览地址（相同内容复用） */
export function htmlPreviewUrl(html: string): Promise<string> {
  let p = previewCache.get(html)
  if (!p) {
    p = window.api.htmlPreview(html)
    previewCache.set(html, p)
    if (previewCache.size > 150) previewCache.delete(previewCache.keys().next().value!)
  }
  return p
}

// ---------- 保存图片 ----------
function utf8ToBase64(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export const svgDataUrl = (svg: string): string => `data:image/svg+xml;base64,${utf8ToBase64(svg)}`

/** SVG 转 PNG（2 倍分辨率，白色背景）；失败时返回 null */
async function svgToPng(svg: string): Promise<string | null> {
  try {
    const img = new Image()
    img.src = svgDataUrl(svg)
    await img.decode()
    const scale = Math.min(2, 8000 / Math.max(img.naturalWidth, img.naturalHeight, 1))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]
  } catch {
    return null
  }
}

const stamp = (): string => {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** 保存图表：可选 PNG 或 SVG */
export async function saveSvg(svg: string, name: string): Promise<string | null> {
  const png = await svgToPng(svg)
  const variants = [...(png ? [{ ext: 'png', data: png }] : []), { ext: 'svg', data: utf8ToBase64(svg) }]
  return window.api.saveImage(`${name}-${stamp()}`, variants)
}

/** 保存模型生成的图片（原格式） */
export function saveImageData(mimeType: string, data: string): Promise<string | null> {
  const ext = (mimeType.split('/')[1] ?? 'png').replace('svg+xml', 'svg').replace('jpg', 'jpeg')
  return window.api.saveImage(`图片-${stamp()}`, [{ ext, data }])
}
