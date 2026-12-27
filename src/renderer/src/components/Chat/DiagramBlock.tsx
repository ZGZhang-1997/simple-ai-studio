import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Code,
  Download,
  Image as ImageIcon,
  LoaderCircle,
  Moon,
  RotateCcw,
  Sun,
  ZoomIn,
  ZoomOut,
  type LucideIcon
} from 'lucide-react'
import { DIAGRAM_LABELS, type DiagramKind, type RenderResult } from '@shared/diagrams'
import { darkSvg } from '../../lib/darkSvg'
import { htmlPreviewUrl, peekDiagram, renderDiagram, saveSvg, svgDataUrl } from '../../lib/diagrams'
import { useDarkTheme } from '../../lib/useDarkTheme'
import { showToast } from '../../store/uiStore'
import { CopyButton } from './CopyButton'

interface ToolProps {
  icon: LucideIcon
  label: string
  title: string
  disabled?: boolean
  onClick: () => void
}

function Tool({ icon: Icon, label, ...rest }: ToolProps): React.JSX.Element {
  return (
    <button className="mini-btn" {...rest}>
      <Icon size="1em" />
      <span>{label}</span>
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

/** 「放大」「缩小」的各级比例；1 为默认大小 */
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8]

interface Props {
  kind: DiagramKind
  code: string
  /** 代码块已经完整（生成中的回复里，代码块结束后才渲染） */
  ready: boolean
  /** 高亮后的代码 */
  children: React.ReactNode
}

/** 可渲染的代码块：默认显示渲染图，可切换为原代码 */
export default function DiagramBlock({ kind, code, ready, children }: Props): React.JSX.Element {
  const [showCode, setShowCode] = useState(false)
  const [zoom, setZoom] = useState(1)
  /** 渲染图本身的宽度 */
  const [natural, setNatural] = useState(0)
  const themeDark = useDarkTheme()
  const [dark, setDark] = useState(themeDark)
  // 切换主题后底色回到默认（与主题一致）
  const [lastTheme, setLastTheme] = useState(themeDark)
  if (lastTheme !== themeDark) {
    setLastTheme(themeDark)
    setDark(themeDark)
  }
  const viewRef = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ x: number; y: number } | null>(null)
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

  const source = result?.ok ? result.svg : null
  const rendered = kind === 'html' ? !!previewUrl : !!source
  const showImage = ready && !showCode && !!source
  const svg = useMemo(() => (!showImage ? '' : dark ? darkSvg(source) : source), [showImage, source, dark])
  const imgSrc = useMemo(() => (svg ? svgDataUrl(svg) : ''), [svg])

  const zoomTo = (next: number): void => {
    const view = viewRef.current
    if (view) {
      // 以看得见的部分的中心缩放
      const r = view.getBoundingClientRect()
      const area = view.closest('.chat-scroll')?.getBoundingClientRect() ?? r
      const middle = (Math.max(r.top, area.top) + Math.min(r.bottom, area.bottom)) / 2
      anchor.current = {
        x: (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth,
        y: (view.scrollTop + middle - r.top) / view.scrollHeight
      }
    }
    setZoom(next)
  }
  useLayoutEffect(() => {
    const view = viewRef.current
    const at = anchor.current
    anchor.current = null
    if (!view || !at) return
    view.scrollLeft = at.x * view.scrollWidth - view.clientWidth / 2
    view.scrollTop = at.y * view.scrollHeight - view.clientHeight / 2
    // 高度变化后让对话区重新判断是否停在底部，否则会滚到底，按钮从鼠标下移走
    view.closest('.chat-scroll')?.dispatchEvent(new Event('scroll'))
  }, [zoom])
  const larger = ZOOMS.find((z) => z > zoom)
  const smaller = ZOOMS.findLast((z) => z < zoom)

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
    // data-theme 使滚动条等也按底色显示
    body = (
      <div
        className={`diagram-view${zoom > 1 ? ' zoomed' : zoom < 1 ? ' reduced' : ''}`}
        ref={viewRef}
        data-theme={dark ? 'dark' : 'light'}
        style={
          zoom === 1
            ? undefined
            : ({
                '--img-w': `calc(min(100cqw - 1.8rem, var(--image-w), ${natural}px) * ${zoom})`
              } as React.CSSProperties)
        }
      >
        <img
          src={imgSrc}
          alt={`${DIAGRAM_LABELS[kind]} 图`}
          draggable={false}
          onLoad={(e) => setNatural(e.currentTarget.naturalWidth)}
        />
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
            <Tool
              icon={showCode ? ImageIcon : Code}
              label={showCode ? '显示渲染图' : '显示原代码'}
              title={showCode ? '显示渲染图' : '显示原代码'}
              onClick={() => setShowCode((v) => !v)}
            />
          )}
          {svg && (
            <>
              <Tool
                icon={ZoomIn}
                label="放大"
                title="放大"
                disabled={!natural || !larger}
                onClick={() => larger && zoomTo(larger)}
              />
              <Tool
                icon={ZoomOut}
                label="缩小"
                title="缩小"
                disabled={!natural || !smaller}
                onClick={() => smaller && zoomTo(smaller)}
              />
              <Tool
                icon={RotateCcw}
                label="还原"
                title="恢复默认大小"
                disabled={zoom === 1}
                onClick={() => zoomTo(1)}
              />
              <Tool
                icon={dark ? Sun : Moon}
                label={dark ? '白底' : '黑底'}
                title={dark ? '换成白底' : '换成黑底'}
                onClick={() => setDark(!dark)}
              />
            </>
          )}
          <CopyButton text={code} label="复制原代码" title="复制原代码" />
          {svg && <DownloadButton onSave={() => saveSvg(svg, DIAGRAM_LABELS[kind], dark)} />}
        </div>
      </div>
      {body}
    </div>
  )
}
