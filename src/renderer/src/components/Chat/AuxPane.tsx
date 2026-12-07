import { useEffect, useLayoutEffect, useRef } from 'react'
import { ChevronsDownUp, ChevronsUpDown, X } from 'lucide-react'
import { closeAux, setAllAuxTurns, useApp } from '../../store/appStore'
import TurnItem from './TurnItem'

/** 距底部小于该距离视为停在底部，显示的会话生成新内容时跟随 */
const STICK_GAP = 60

/** 小窗四边和四角的拖动条 */
export type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
const DIRS: ResizeDir[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

/**
 * 辅助窗口：在主会话右侧分屏显示一个会话，只读，用于对照浏览。
 * 内容随该会话的修改同步更新；会话被删除（或移入回收站）后留空。
 * 拖动名字条可在分屏与小窗之间切换、移动小窗（由 ChatView 处理）。
 */
export default function AuxPane({
  mainId,
  auxId,
  style,
  floating,
  docking,
  onTitleDown,
  onResizeDown
}: {
  mainId: string
  auxId: string
  style?: React.CSSProperties
  /** 小窗形态 */
  floating?: boolean
  /** 正拖到会话区右边界，松开即回到分屏 */
  docking?: boolean
  onTitleDown?: (e: React.MouseEvent) => void
  onResizeDown?: (dir: ResizeDir, e: React.MouseEvent) => void
}): React.JSX.Element {
  const meta = useApp((s) => s.tree.sessions.find((m) => m.id === auxId))
  const loaded = useApp((s) => s.sessions[auxId])
  const expanded = useApp((s) => s.auxExpanded[mainId])
  const busy = useApp((s) => !!s.streams[auxId])
  const session = meta ? loaded : undefined
  const turns = session?.turns ?? []
  const anyExpanded = turns.some((t) => expanded?.[t.id])
  const scrollRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  // 打开（或换成别的会话、内容加载完成）时滚动到底部
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
    stick.current = true
  }, [auxId, !!session])

  // 内容变化（如该会话正在生成）时，停在底部的跟随新内容
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [session])

  // 展开或收起轮次不触发滚动事件，需重新判断是否停在底部
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_GAP
  }, [expanded])

  useEffect(() => {
    const el = scrollRef.current
    const inner = innerRef.current
    if (!el) return
    const onScroll = (): void => {
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_GAP
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    // 拖动分界线、图表渲染完成等使高度变化时：原本停在底部的保持在底部
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight
    })
    ro.observe(el)
    if (inner) ro.observe(inner)
    return () => {
      el.removeEventListener('scroll', onScroll)
      ro.disconnect()
    }
  }, [])

  return (
    <div className={`chat aux-pane${floating ? ' floating' : ''}${docking ? ' docking' : ''}`} style={style}>
      <div
        className="chat-toolbar"
        onMouseDown={onTitleDown}
        title={floating ? '拖动名字条移动小窗；拖到会话区右边界恢复分屏' : '拖动名字条变为小窗'}
      >
        <div className="chat-toolbar-side" />
        <div className="chat-toolbar-center">
          <span className="chat-title" title={meta?.title}>
            {meta?.title ?? ''}
          </span>
        </div>
        <div className="chat-toolbar-side right">
          {turns.length > 0 && (
            <button
              className="mini-btn"
              onClick={() => setAllAuxTurns(mainId, !anyExpanded)}
              title={anyExpanded ? '全部收起' : '全部展开'}
            >
              {anyExpanded ? <ChevronsDownUp size="1em" /> : <ChevronsUpDown size="1em" />}
              <span>{anyExpanded ? '全部收起' : '全部展开'}</span>
            </button>
          )}
          <button className="icon-btn aux-close" title="关闭辅助窗口" onClick={() => closeAux(mainId)}>
            <X size="1.05em" />
          </button>
        </div>
      </div>
      <div className="chat-scroll" ref={scrollRef}>
        <div className="chat-inner" ref={innerRef}>
          {session && turns.length === 0 && <div className="aux-empty">这个会话还没有对话</div>}
          {turns.map((t, i) => (
            <TurnItem
              key={t.id}
              sessionId={auxId}
              turn={t}
              expanded={!!expanded?.[t.id]}
              isLast={i === turns.length - 1}
              busy={busy}
              showToc={false}
              auxOf={mainId}
            />
          ))}
        </div>
      </div>
      {floating &&
        DIRS.map((d) => <div key={d} className={`aux-handle ${d}`} onMouseDown={(e) => onResizeDown?.(d, e)} />)}
    </div>
  )
}
