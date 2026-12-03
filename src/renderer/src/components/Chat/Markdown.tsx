import { memo, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import { Check, Copy } from 'lucide-react'

interface HastNode {
  type: string
  value?: string
  tagName?: string
  properties?: { className?: string[] }
  children?: HastNode[]
}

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

export function CopyButton({ text, label }: { text: string; label?: string }): React.JSX.Element {
  const [done, setDone] = useState(false)
  return (
    <button
      className="mini-btn"
      title="复制"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1200)
      }}
    >
      {done ? <Check size="1em" /> : <Copy size="1em" />}
      {label && <span>{done ? '已复制' : label}</span>}
    </button>
  )
}

const components: Components = {
  pre({ node, children }) {
    const code = (node as HastNode | undefined)?.children?.find((c) => c.tagName === 'code')
    const cls = code?.properties?.className ?? []
    const lang = cls.find((c) => c.startsWith('language-'))?.slice(9) ?? ''
    return (
      <div className="code-block">
        <div className="code-head">
          <span className="code-lang">{lang || 'text'}</span>
          <CopyButton text={hastText(code).replace(/\n$/, '')} label="复制" />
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

function MarkdownImpl({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="markdown">
      <ReactMarkdown
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        remarkPlugins={remarkPlugins as any}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        rehypePlugins={rehypePlugins as any}
        components={components}
      >
        {normalizeMath(text)}
      </ReactMarkdown>
    </div>
  )
}

export default memo(MarkdownImpl)
