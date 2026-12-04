import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChevronsDownUp, ChevronsUpDown, ChevronUp, Pencil, Sparkles } from 'lucide-react'
import { collapseTurn, renameSession, setAllTurns, useApp } from '../../store/appStore'
import RenameInput from '../common/RenameInput'
import TurnItem from './TurnItem'
import Composer from './Composer'

/** 距底部小于该距离视为停在底部，生成过程中跟随新内容 */
const STICK_GAP = 60

/** 与对话区上下中线相交的展开轮次（不含浮在下方的发送框） */
function centerTurnId(el: HTMLElement): string | null {
  const r = el.getBoundingClientRect()
  const composer = el.parentElement?.querySelector<HTMLElement>('.composer')?.offsetHeight ?? 0
  const mid = r.top + (r.height - composer) / 2
  for (const t of el.querySelectorAll<HTMLElement>('.turn:not(.collapsed)')) {
    const b = t.getBoundingClientRect()
    if (b.top <= mid && b.bottom >= mid) return t.dataset.turn ?? null
  }
  return null
}

export default function ChatView({ sessionId }: { sessionId: string }): React.JSX.Element {
  const session = useApp((s) => s.sessions[sessionId])
  const expanded = useApp((s) => s.expanded[sessionId])
  const busy = useApp((s) => !!s.streams[sessionId])
  const title = useApp((s) => s.tree.sessions.find((m) => m.id === sessionId)?.title ?? '')
  const [renaming, setRenaming] = useState(false)
  const [centerId, setCenterId] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const lastCount = useRef(0)

  const updateCenter = useCallback(() => {
    const el = scrollRef.current
    if (el) setCenterId(centerTurnId(el))
  }, [])

  // 打开会话时滚动到底部
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
    lastCount.current = session?.turns.length ?? 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 内容变化时：新一轮开始强制滚到底；生成过程中若用户停在底部则跟随
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !session) return
    const n = session.turns.length
    if (n > lastCount.current) stick.current = true
    lastCount.current = n
    if (stick.current) el.scrollTop = el.scrollHeight
    updateCenter()
  }, [session, updateCenter])

  useEffect(() => {
    const el = scrollRef.current
    const inner = innerRef.current
    if (!el) return
    const gap = (): number => el.scrollHeight - el.scrollTop - el.clientHeight
    /** 正在拖动滚动条 */
    let dragging = false
    /** 拖动时是否拖到了底端（之后新内容使位置离开底部不算，往上拖才算离开） */
    let dragAtBottom = false
    let lastTop = 0
    let raf = 0
    const onScroll = (): void => {
      if (dragging) {
        if (gap() < 2) dragAtBottom = true
        else if (el.scrollTop < lastTop - 1) dragAtBottom = false
      } else stick.current = gap() < STICK_GAP
      lastTop = el.scrollTop
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0
          updateCenter()
        })
      }
    }
    // 按住滚动条时浏览器把位置固定在拖到的地方，生成中新内容不断加在下方，
    // 所以拖动期间不跟随，松开时若拖到了底端再回到底部并继续跟随
    const onDown = (e: MouseEvent): void => {
      if (e.target !== el || e.offsetX < el.clientWidth) return
      dragging = true
      dragAtBottom = gap() < 2
      lastTop = el.scrollTop
      stick.current = false
    }
    const onUp = (): void => {
      if (!dragging) return
      dragging = false
      stick.current = dragAtBottom || gap() < STICK_GAP
      if (stick.current) el.scrollTop = el.scrollHeight
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    el.addEventListener('mousedown', onDown)
    window.addEventListener('mouseup', onUp)
    // 拖动分割线、缩放窗口、图表渲染完成等使内容高度变化时：原本停在底部的保持在底部
    const ro = new ResizeObserver(() => {
      if (stick.current && !dragging) el.scrollTop = el.scrollHeight
      updateCenter()
    })
    ro.observe(el)
    if (inner) ro.observe(inner)
    // 发送框浮在对话区上，对话区底部留出它的高度；发送框变高时停在底部的保持在底部
    const root = rootRef.current
    const composer = root?.querySelector<HTMLElement>('.composer')
    const cro = new ResizeObserver(() => {
      if (!root || !composer) return
      root.style.setProperty('--composer-h', `${composer.offsetHeight}px`)
      if (stick.current && !dragging) el.scrollTop = el.scrollHeight
    })
    if (composer) cro.observe(composer)
    return () => {
      el.removeEventListener('scroll', onScroll)
      el.removeEventListener('mousedown', onDown)
      window.removeEventListener('mouseup', onUp)
      cancelAnimationFrame(raf)
      ro.disconnect()
      cro.disconnect()
    }
  }, [updateCenter])

  // 展开或收起轮次不触发滚动事件，需重新判断是否停在底部
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_GAP
    updateCenter()
  }, [expanded, updateCenter])

  if (!session) return <div className="chat" ref={rootRef} />

  const turns = session.turns
  const anyExpanded = turns.some((t) => expanded?.[t.id])

  /** 收起与中线相交的那一轮；它的开头已滚出视野时，让收起后的那一行出现在顶部 */
  const collapseCenter = (): void => {
    const el = scrollRef.current
    if (!el || !centerId) return
    flushSync(() => collapseTurn(sessionId, centerId))
    const row = el.querySelector<HTMLElement>(`[data-turn="${centerId}"]`)
    if (row) {
      const offset = row.getBoundingClientRect().top - el.getBoundingClientRect().top
      if (offset < 0) el.scrollTop += offset - 8
    }
    updateCenter()
  }

  return (
    <div className="chat" ref={rootRef}>
      <div className="chat-toolbar">
        {renaming ? (
          <RenameInput
            className="rename-input chat-rename"
            initial={title}
            onDone={(v) => {
              setRenaming(false)
              if (v !== null) renameSession(sessionId, v)
            }}
          />
        ) : (
          <>
            <span className="chat-title" title={title}>
              {title}
            </span>
            <button className="icon-btn chat-rename-btn" title="重命名会话" onClick={() => setRenaming(true)}>
              <Pencil size="0.9em" />
            </button>
          </>
        )}
        {turns.length > 0 && <span className="chat-count">共 {turns.length} 轮对话</span>}
        <div className="spacer" />
        {anyExpanded && (
          <button
            className="mini-btn"
            onClick={collapseCenter}
            disabled={!centerId}
            title={centerId ? '收起位于窗口中间的那一轮对话' : '窗口中间没有展开的对话'}
          >
            <ChevronUp size="1em" />
            <span>收起此轮对话</span>
          </button>
        )}
        {turns.length > 0 && (
          <button
            className="mini-btn"
            onClick={() => setAllTurns(sessionId, !anyExpanded)}
            title={anyExpanded ? '全部收起' : '全部展开'}
          >
            {anyExpanded ? <ChevronsDownUp size="1em" /> : <ChevronsUpDown size="1em" />}
            <span>{anyExpanded ? '全部收起' : '全部展开'}</span>
          </button>
        )}
      </div>
      <div className="chat-scroll" ref={scrollRef}>
        <div className="chat-inner" ref={innerRef}>
          {turns.length === 0 ? (
            <div className="chat-empty">
              <Sparkles size="2rem" />
              <div>有什么可以帮你的？</div>
              <div className="chat-empty-sub">当前模型：{session.params.model}</div>
            </div>
          ) : (
            turns.map((t, i) => (
              <TurnItem
                key={t.id}
                sessionId={sessionId}
                turn={t}
                expanded={!!expanded?.[t.id]}
                isLast={i === turns.length - 1}
                busy={busy}
              />
            ))
          )}
        </div>
      </div>
      <Composer sessionId={sessionId} params={session.params} busy={busy} />
    </div>
  )
}
