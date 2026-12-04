// 后台线程：把图表代码渲染成 SVG（Graphviz、D2、Typst、TikZ/PGFPlots、Asymptote），不阻塞主进程
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parentPort } from 'node:worker_threads'
import type { MainDiagramKind, RenderResult } from '@shared/diagrams'

export interface RenderJob {
  id: number
  kind: Exclude<MainDiagramKind, 'plantuml'>
  code: string
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// ---------- Graphviz ----------
let vizP: Promise<import('@viz-js/viz').Viz> | null = null
async function graphviz(code: string): Promise<RenderResult> {
  vizP ??= import('@viz-js/viz').then((m) => m.instance())
  const r = (await vizP).render(code, { format: 'svg' })
  if (r.status === 'success') return { ok: true, svg: r.output }
  return { ok: false, error: r.errors.map((e) => e.message).join('\n') || '渲染失败' }
}

// ---------- D2 ----------
let d2: import('@terrastruct/d2').D2 | null = null
async function renderD2(code: string): Promise<RenderResult> {
  if (!d2) {
    const { D2 } = await import('@terrastruct/d2')
    d2 = new D2()
  }
  try {
    return { ok: true, svg: await d2.renderSVG(code, { pad: 20 }) }
  } catch (e) {
    // 语法错误是 JSON 数组：[{ range, errmsg }]
    try {
      const list = JSON.parse(message(e)) as { errmsg?: string }[]
      if (Array.isArray(list)) return { ok: false, error: list.map((x) => x.errmsg ?? '').join('\n') }
    } catch {
      /* 不是 JSON，按原样显示 */
    }
    throw e
  }
}

// ---------- Typst ----------
type TypstCompiler = import('@myriaddreamin/typst-ts-node-compiler').NodeCompiler
let typstC: TypstCompiler | null = null
async function typst(code: string): Promise<RenderResult> {
  if (!typstC) {
    const { NodeCompiler } = await import('@myriaddreamin/typst-ts-node-compiler')
    // 工作目录用一个空文件夹：文档无法读取本机的其他文件
    const workspace = join(tmpdir(), 'simple-ai-studio-typst')
    mkdirSync(workspace, { recursive: true })
    typstC = NodeCompiler.create({ workspace })
  }
  // 页面大小随内容；文档里自己设置的 page 会覆盖这一行
  const r = typstC.compile({ mainFileContent: '#set page(width: auto, height: auto, margin: 10pt)\n' + code })
  const err = r.takeError()
  if (err || !r.result) {
    const diags = (err?.shortDiagnostics ?? []) as { message?: string; hints?: string[] }[]
    return { ok: false, error: diags.map((d) => [d.message, ...(d.hints ?? []).map((h) => `提示：${h}`)].join('\n')).join('\n') || '编译失败' }
  }
  const svg = typstC.plainSvg(r.result)
  typstC.evictCache(30)
  return { ok: true, svg }
}

// ---------- TikZ / PGFPlots ----------
/** node-tikzjax 自带的宏包，其余 \usepackage 忽略 */
const TEX_PACKAGES = new Set(['chemfig', 'tikz-cd', 'circuitikz', 'pgfplots', 'array', 'amsmath', 'amstext', 'amsfonts', 'amssymb', 'tikz-3dplot'])

interface TexInput {
  body: string
  texPackages: Record<string, string>
  tikzLibraries: string
  addToPreamble: string
}

/** 把完整的 LaTeX 文档或片段整理成 node-tikzjax 需要的形式（standalone 文档，宏包另外传入） */
export function prepareTex(code: string, pgfplots: boolean): TexInput {
  const texPackages: Record<string, string> = {}
  const libraries: string[] = []
  const preamble: string[] = []
  let src = code.replace(/^\s*%.*$/gm, '')
  const begin = src.indexOf('\\begin{document}')
  let head = begin >= 0 ? src.slice(0, begin) : ''
  let body = begin >= 0 ? src.slice(begin) : src
  const take = (text: string): string =>
    text
      .replace(/\\documentclass(\[[^\]]*\])?\{[^}]*\}/g, '')
      .replace(/\\usepackage(?:\[([^\]]*)\])?\{([^}]*)\}/g, (_m, opt: string | undefined, names: string) => {
        for (const n of names.split(',').map((s) => s.trim())) if (TEX_PACKAGES.has(n)) texPackages[n] = opt ?? ''
        return ''
      })
      .replace(/\\usetikzlibrary\{([^}]*)\}/g, (_m, libs: string) => {
        libraries.push(...libs.split(',').map((s) => s.trim()).filter(Boolean))
        return ''
      })
  head = take(head)
  if (head.trim()) preamble.push(head.trim())
  if (begin < 0) {
    // 片段：开头的宏包、库、样式设置属于导言区
    body = take(body)
    const m = body.match(/^\s*((?:\\(?:pgfplotsset|usepgfplotslibrary|tikzset|definecolor|newcommand|renewcommand|def)\b[^\n]*\n\s*)*)/)
    if (m?.[1].trim()) {
      preamble.push(m[1].trim())
      body = body.slice(m[0].length)
    }
    body = `\\begin{document}\n${body.trim()}\n\\end{document}`
  } else {
    const end = body.indexOf('\\end{document}')
    if (end >= 0) body = body.slice(0, end + '\\end{document}'.length)
  }
  if (pgfplots || /\\begin\{(axis|semilogxaxis|semilogyaxis|loglogaxis|polaraxis)\}/.test(body)) {
    texPackages.pgfplots ??= ''
    if (!/\\pgfplotsset\{[^}]*compat/.test(preamble.join('\n'))) preamble.unshift('\\pgfplotsset{compat=1.16}')
  }
  return { body, texPackages, tikzLibraries: [...new Set(libraries)].join(','), addToPreamble: preamble.join('\n') }
}

const FONT_DIR = (): string => join(dirname(require.resolve('node-tikzjax/package.json')), 'css', 'bakoma', 'ttf')
const fontCache = new Map<string, string>()

/** 把 SVG 用到的 Computer Modern 字体嵌入进去，图片单独保存或显示时文字也正确 */
async function embedTexFonts(svg: string): Promise<string> {
  const families = new Set([...svg.matchAll(/font-family="([\w-]+)"/g)].map((m) => m[1]))
  const faces: string[] = []
  for (const f of families) {
    if (!/^[a-z0-9]+$/.test(f)) continue
    if (!fontCache.has(f)) {
      const file = join(FONT_DIR(), `${f}.ttf`)
      fontCache.set(f, existsSync(file) ? (await fs.readFile(file)).toString('base64') : '')
    }
    const data = fontCache.get(f)
    if (data) faces.push(`@font-face{font-family:${f};src:url(data:font/ttf;base64,${data})}`)
  }
  if (!faces.length) return svg
  return svg.replace(/<svg\b[^>]*>/, (open) => `${open}<defs><style>${faces.join('')}</style></defs>`)
}

async function tikz(code: string, pgfplots: boolean): Promise<RenderResult> {
  type Tex2Svg = typeof import('node-tikzjax').default
  const m = (await import('node-tikzjax')) as unknown as { default: Tex2Svg | { default: Tex2Svg } }
  const tex2svg = typeof m.default === 'function' ? m.default : m.default.default
  const input = prepareTex(code, pgfplots)
  // TeX 的日志通过 console.log 输出，出错时从中找出错误信息
  const log: string[] = []
  const origLog = console.log
  console.log = (...args: unknown[]) => void log.push(args.map(String).join(' '))
  try {
    const svg = await tex2svg(input.body, {
      showConsole: true,
      texPackages: input.texPackages,
      tikzLibraries: input.tikzLibraries,
      addToPreamble: input.addToPreamble
    })
    return { ok: true, svg: await embedTexFonts(svg) }
  } catch (e) {
    const lines = log.join('\n').split('\n')
    const i = lines.findIndex((l) => l.startsWith('! '))
    const detail = i >= 0 ? lines.slice(i, i + 3).filter((l) => l.trim() && !l.startsWith('?')).join('\n') : ''
    return { ok: false, error: detail || message(e) }
  } finally {
    console.log = origLog
  }
}

// ---------- Asymptote（需要本机安装） ----------
function findAsy(): string {
  for (const dir of [process.env['ProgramFiles'], process.env['ProgramFiles(x86)']]) {
    const p = dir && join(dir, 'Asymptote', 'asy.exe')
    if (p && existsSync(p)) return p
  }
  return 'asy'
}

async function asymptote(code: string): Promise<RenderResult> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'sas-asy-'))
  try {
    await fs.writeFile(join(dir, 'in.asy'), code)
    const run = (): Promise<string> =>
      new Promise((resolve, reject) => {
        execFile(
          findAsy(),
          ['-f', 'svg', '-noV', '-o', 'out', 'in.asy'],
          { cwd: dir, timeout: 30_000, windowsHide: true },
          (err, _out, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(stderr))
        )
      })
    try {
      await run()
    } catch (e) {
      const err = e as NodeJS.ErrnoException & { stderr?: string; killed?: boolean }
      if (err.code === 'ENOENT') {
        return { ok: false, error: '没有找到 Asymptote。安装 Asymptote（以及 LaTeX 和 dvisvgm）并加入 PATH 后即可渲染。' }
      }
      if (err.killed) return { ok: false, error: 'Asymptote 运行超时（30 秒）' }
      return { ok: false, error: (err.stderr || message(e)).trim() }
    }
    const out = join(dir, 'out.svg')
    if (!existsSync(out)) return { ok: false, error: 'Asymptote 没有生成图片' }
    return { ok: true, svg: await fs.readFile(out, 'utf8') }
  } finally {
    void fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function run(job: RenderJob): Promise<RenderResult> {
  try {
    switch (job.kind) {
      case 'graphviz':
        return await graphviz(job.code)
      case 'd2':
        return await renderD2(job.code)
      case 'typst':
        return await typst(job.code)
      case 'tikz':
      case 'pgfplots':
        return await tikz(job.code, job.kind === 'pgfplots')
      case 'asymptote':
        return await asymptote(job.code)
    }
  } catch (e) {
    return { ok: false, error: message(e) }
  }
}

// 逐个处理：TeX 引擎不能同时运行多个
let queue = Promise.resolve()
parentPort?.on('message', (job: RenderJob) => {
  queue = queue.then(async () => parentPort!.postMessage({ id: job.id, result: await run(job) }))
})
