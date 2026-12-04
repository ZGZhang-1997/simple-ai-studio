/** 回复中可以渲染的代码块 */
export type DiagramKind =
  | 'mermaid'
  | 'plantuml'
  | 'graphviz'
  | 'd2'
  | 'svg'
  | 'html'
  | 'vegalite'
  | 'tikz'
  | 'pgfplots'
  | 'asymptote'
  | 'typst'

/** 在主进程（后台线程或在线服务）渲染的种类；其余在界面中渲染 */
export type MainDiagramKind = Extract<DiagramKind, 'plantuml' | 'graphviz' | 'd2' | 'tikz' | 'pgfplots' | 'asymptote' | 'typst'>

export const DIAGRAM_LABELS: Record<DiagramKind, string> = {
  mermaid: 'Mermaid',
  plantuml: 'PlantUML',
  graphviz: 'Graphviz',
  d2: 'D2',
  svg: 'SVG',
  html: 'HTML',
  vegalite: 'Vega-Lite',
  tikz: 'TikZ',
  pgfplots: 'PGFPlots',
  asymptote: 'Asymptote',
  typst: 'Typst'
}

export type RenderResult = { ok: true; svg: string } | { ok: false; error: string }

const BY_LANG: Record<string, DiagramKind> = {
  mermaid: 'mermaid',
  mmd: 'mermaid',
  plantuml: 'plantuml',
  puml: 'plantuml',
  uml: 'plantuml',
  dot: 'graphviz',
  graphviz: 'graphviz',
  gv: 'graphviz',
  d2: 'd2',
  svg: 'svg',
  html: 'html',
  htm: 'html',
  'vega-lite': 'vegalite',
  vegalite: 'vegalite',
  vl: 'vegalite',
  tikz: 'tikz',
  pgfplots: 'pgfplots',
  asymptote: 'asymptote',
  asy: 'asymptote',
  typst: 'typst',
  typ: 'typst'
}

const isSvgSource = (code: string): boolean => /^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(code) && /<\/svg>$/i.test(code)

/** 根据代码块的语言标记（及内容）判断能否渲染；不能渲染时返回 null */
export function diagramKind(lang: string, code: string): DiagramKind | null {
  const l = lang.toLowerCase()
  const c = code.trim()
  const kind = BY_LANG[l]
  if (kind === 'html' || kind === 'svg') return isSvgSource(c) ? 'svg' : kind === 'svg' ? null : 'html'
  if (kind === 'tikz' && /\\begin\{axis\}/.test(c)) return 'pgfplots'
  if (kind) return kind
  if ((l === 'xml' || l === '') && isSvgSource(c)) return 'svg'
  if (l === 'json' && /"\$schema"\s*:\s*"[^"]*vega-lite/.test(c)) return 'vegalite'
  if ((l === 'latex' || l === 'tex') && /\\begin\{tikzpicture\}/.test(c)) {
    return /\\begin\{(axis|semilogxaxis|semilogyaxis|loglogaxis|polaraxis)\}/.test(c) ? 'pgfplots' : 'tikz'
  }
  if ((l === '' || l === 'text' || l === 'txt') && /^@start(uml|mindmap|wbs|gantt|json|yaml)/.test(c)) return 'plantuml'
  return null
}
