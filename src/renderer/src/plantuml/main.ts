// PlantUML 官方的 JavaScript 版引擎。需要网页环境（测量文字、生成 SVG），因此在单独的隐藏页面中运行
import { renderToString } from '@plantuml/core'
import * as Viz from '@viz-js/viz'
import type { RenderResult } from '@shared/diagrams'

/** 引擎按需加载的文件：主题、表情、图标，以及 C4 扩展库（C4-PlantUML 2.14.0，MIT 许可） */
const RESOURCES: Record<string, () => Promise<unknown>> = {
  'themes.js': () => import('@plantuml/core/themes.js'),
  'emoji.js': () => import('@plantuml/core/emoji.js'),
  'openiconic.js': () => import('@plantuml/core/openiconic.js'),
  'c4.min.js': () => import('./c4.min.js')
}

/** 引用 C4-PlantUML 的网址或文件时，改用内置的 */
const useBuiltinC4 = (code: string): string =>
  code.replace(/^(\s*!include)(?:url)?\s+(?:\S*\/)?(C4(?:_\w+)?)\.puml\s*$/gim, '$1 <C4/$2>')

/** 代码有错时引擎返回的是写有错误信息的图片：从中取出行号和原因；正常的图返回 null */
function errorIn(svg: string, addedLines: number): string | null {
  const texts = [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('text')].map((t) =>
    (t.textContent ?? '').replace(/\s+/g, ' ').trim()
  )
  const line = texts[0]?.startsWith('PlantUML version') && texts[1]?.match(/^\[From .*\(line (\d+)\) \]$/)
  if (!line) return null
  const reason = texts.at(-1)!
  const include = reason.match(/^cannot include (.+)/i)
  return (
    `第 ${Number(line[1]) - addedLines} 行：` +
    (include ? `无法引入 ${include[1]}（只内置了 C4 扩展库，不能引入其他扩展库、网址和文件）` : reason)
  )
}

Object.assign(globalThis, {
  PLANTUML_VIZ: Viz,
  PLANTUML_STDLIB_LOADER(url: string, ok: () => void, err: (message: string) => void) {
    const load = RESOURCES[url]
    if (load) load().then(ok, (e: unknown) => err(String(e)))
    else err(`没有内置 ${url}`)
  },
  renderPlantuml(code: string): Promise<RenderResult> {
    // 没有 @start… 的片段按 UML 处理
    const bare = !/^\s*@start/m.test(code)
    const source = useBuiltinC4(bare ? `@startuml\n${code}\n@enduml` : code)
    return new Promise((resolve) =>
      renderToString(
        source.split(/\r\n|\r|\n/),
        (svg) => {
          const error = errorIn(svg, bare ? 1 : 0)
          resolve(error === null ? { ok: true, svg } : { ok: false, error })
        },
        (error) => resolve({ ok: false, error })
      )
    )
  }
})
