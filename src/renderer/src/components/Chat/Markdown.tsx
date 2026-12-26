import { createContext, memo, useContext } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import { diagramKind, type DiagramKind } from '@shared/diagrams'
import { CopyButton } from './CopyButton'
import DiagramBlock from './DiagramBlock'

interface HastNode {
  type: string
  value?: string
  tagName?: string
  properties?: { className?: string[] }
  children?: HastNode[]
  position?: { start: { offset?: number }; end: { offset?: number } }
}

/** 当前渲染的 Markdown 源文本，以及是否仍在生成（用于判断代码块是否已经结束） */
const SourceContext = createContext({ source: '', streaming: false })

function hastText(n: HastNode | undefined): string {
  if (!n) return ''
  if (n.type === 'text') return n.value ?? ''
  return (n.children ?? []).map(hastText).join('')
}

/**
 * 公式定界符规范化（跳过代码块与行内代码）：
 *  - \[ \] → 块级 $$，\( \) → 行内 $
 *  - 独占一行的 $$...$$ 转成块级公式（remark-math 默认把单行 $$...$$ 当作行内公式）
 */
function normalizeMath(src: string): string {
  if (!src.includes('\\(') && !src.includes('\\[') && !src.includes('$$')) return src
  return src
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g)
    .map((part, i) => {
      if (i % 2 === 1) return part
      return part
        .replace(/\\\[([\s\S]+?)\\\]/g, (_m, body: string) => `\n$$\n${body.trim()}\n$$\n`)
        .replace(/\\\(([\s\S]+?)\\\)/g, (_m, body: string) => `$${body.trim()}$`)
        .replace(/^[ \t]*\$\$([^\n]+?)\$\$[ \t]*$/gm, (_m, body: string) => `$$\n${body.trim()}\n$$`)
    })
    .join('')
}

/** 可渲染的代码块：生成中的回复里，等代码块的结束标记出现后再渲染 */
function DiagramPre({
  node,
  kind,
  code,
  children
}: {
  node: HastNode | undefined
  kind: DiagramKind
  code: string
  children: React.ReactNode
}): React.JSX.Element {
  const { source, streaming } = useContext(SourceContext)
  let ready = !streaming
  if (!ready) {
    const { start, end } = node?.position ?? {}
    const block = start?.offset != null && end?.offset != null ? source.slice(start.offset, end.offset) : ''
    ready = /\n[ \t]*(`{3,}|~{3,})[ \t]*$/.test(block)
  }
  return (
    <DiagramBlock kind={kind} code={code} ready={ready}>
      {children}
    </DiagramBlock>
  )
}

const components: Components = {
  pre({ node, children }) {
    const code = (node as HastNode | undefined)?.children?.find((c) => c.tagName === 'code')
    const cls = code?.properties?.className ?? []
    const lang = cls.find((c) => c.startsWith('language-'))?.slice(9) ?? ''
    const text = hastText(code).replace(/\n$/, '')
    const kind = diagramKind(lang, text)
    if (kind) {
      return (
        <DiagramPre node={node as HastNode | undefined} kind={kind} code={text}>
          {children}
        </DiagramPre>
      )
    }
    return (
      <div className="code-block">
        <div className="code-head">
          <span className="code-lang">{lang || 'text'}</span>
          <CopyButton text={text} label="复制" />
        </div>
        <pre>{children}</pre>
      </div>
    )
  },
  a({ href, children }) {
    return (
      <a
        href={href}
        title={href}
        onClick={(e) => {
          e.preventDefault()
          if (href) void window.api.openExternal(href)
        }}
      >
        {children}
      </a>
    )
  },
  img({ src, alt }) {
    // 模型引用的运行环境中的图片没有可用的地址，取回后显示在回复下面
    return src ? <img src={src} alt={alt} /> : <>{alt}</>
  },
  table({ children }) {
    return (
      <div className="table-wrap">
        <table>{children}</table>
      </div>
    )
  }
}

const remarkPlugins = [remarkGfm, [remarkMath, { singleDollarTextMath: true }]] as const
const rehypePlugins = [[rehypeKatex, { throwOnError: false, strict: false }], [rehypeHighlight, { detect: false }]] as const

function MarkdownImpl({ text, streaming = false }: { text: string; streaming?: boolean }): React.JSX.Element {
  const source = normalizeMath(text)
  return (
    <div className="markdown">
      <SourceContext.Provider value={{ source, streaming }}>
        <ReactMarkdown
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          remarkPlugins={remarkPlugins as any}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          rehypePlugins={rehypePlugins as any}
          components={components}
        >
          {source}
        </ReactMarkdown>
      </SourceContext.Provider>
    </div>
  )
}

export default memo(MarkdownImpl)
