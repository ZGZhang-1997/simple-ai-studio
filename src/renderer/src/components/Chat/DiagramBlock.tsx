import { useEffect, useMemo, useState } from 'react'
import { Code, Download, Image as ImageIcon, LoaderCircle, Minimize2, MoveHorizontal } from 'lucide-react'
import { DIAGRAM_LABELS, type DiagramKind, type RenderResult } from '@shared/diagrams'
import { htmlPreviewUrl, peekDiagram, renderDiagram, saveSvg, svgDataUrl } from '../../lib/diagrams'
import { showToast } from '../../store/uiStore'
import { CopyButton } from './CopyButton'

export function WideButton({ wide, onToggle }: { wide: boolean; onToggle: () => void }): React.JSX.Element {
  return (
    <button className="mini-btn" title={wide ? '恢复默认宽度' : '加宽显示'} onClick={onToggle}>
      {wide ? <Minimize2 size="1em" /> : <MoveHorizontal size="1em" />}
      <span>{wide ? '还原' : '加宽'}</span>
    </button>
  )
}

export function DownloadButton({ onSave }: { onSave: () => Promise<string | null> }): React.JSX.Element {
  return (
    <button
      className="mini-btn"
      title="选择位置保存图片"
      onClick={async () => {
        try {
          const path = await onSave()
          if (path) showToast(`已保存：${path}`)
        } catch (e) {
          showToast(`保存失败：${(e as Error).message}`)
        }
      }}
    >
      <Download size="1em" />
      <span>下载</span>
    </button>
  )
}

interface Props {
  kind: DiagramKind
  code: string
  /** 代码块已经完整（生成中的回复里，代码块结束后才渲染） */
  ready: boolean
  /** 高亮后的代码 */
  children: React.ReactNode
}

/** 可渲染的代码块：默认显示渲染结果，可切换为原代码 */
export default function DiagramBlock({ kind, code, ready, children }: Props): React.JSX.Element {
  const [showCode, setShowCode] = useState(false)
  const [wide, setWide] = useState(false)
  const [result, setResult] = useState<RenderResult | null>(() => (kind === 'html' ? null : peekDiagram(kind, code)))
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!ready) return
    let alive = true
    if (kind === 'html') {
      void htmlPreviewUrl(code).then((u) => alive && setPreviewUrl(u))
    } else {
      setResult(peekDiagram(kind, code))
      void renderDiagram(kind, code).then((r) => alive && setResult(r))
    }
    return () => {
      alive = false
    }
  }, [kind, code, ready])

  const svg = result?.ok ? result.svg : null
  const imgSrc = useMemo(() => (svg ? svgDataUrl(svg) : ''), [svg])
  const rendered = kind === 'html' ? !!previewUrl : !!svg
  const codeView = <pre>{children}</pre>

  let body: React.ReactNode
  if (!ready || showCode) body = codeView
  else if (kind === 'html') {
    body = previewUrl ? (
      <div className="html-preview">
        <iframe src={previewUrl} sandbox="allow-scripts allow-forms allow-modals" title="HTML 预览" />
      </div>
    ) : (
      <div className="diagram-loading">
        <LoaderCircle className="spin" size="1em" /> 正在加载预览…
      </div>
    )
  } else if (!result) {
    body = (
      <div className="diagram-loading">
        <LoaderCircle className="spin" size="1em" /> 正在渲染…
      </div>
    )
  } else if (svg) {
    body = (
      <div className={`diagram-view${wide ? ' wide' : ''}`}>
        <img src={imgSrc} alt={`${DIAGRAM_LABELS[kind]} 图`} draggable={false} />
      </div>
    )
  } else {
    body = (
      <>
        <div className="diagram-error">渲染失败：{result.ok ? '' : result.error}</div>
        {codeView}
      </>
    )
  }

  return (
    <div className="code-block diagram-block">
      <div className="code-head">
        <span className="code-lang">{DIAGRAM_LABELS[kind]}</span>
        <div className="code-actions">
          {ready && rendered && (
            <button
              className="mini-btn"
              title={showCode ? '显示渲染结果' : '显示原代码'}
              onClick={() => setShowCode((v) => !v)}
            >
              {showCode ? <ImageIcon size="1em" /> : <Code size="1em" />}
              <span>{showCode ? '显示渲染结果' : '显示原代码'}</span>
            </button>
          )}
          {ready && svg && !showCode && (
            <>
              <WideButton wide={wide} onToggle={() => setWide((v) => !v)} />
              <DownloadButton onSave={() => saveSvg(svg, DIAGRAM_LABELS[kind])} />
            </>
          )}
          <CopyButton text={code} label="复制" />
        </div>
      </div>
      {body}
    </div>
  )
}
