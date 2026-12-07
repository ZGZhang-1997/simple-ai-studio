import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Columns2,
  MessageSquarePlus,
  Pencil,
  Sparkles,
  TableOfContents
} from 'lucide-react'
import { AUX_RATIO } from '@shared/defaults'
import type { AuxRect } from '@shared/types'
import {
  closeAux,
  makeSessionPermanent,
  openAux,
  renameSession,
  setAllTurns,
  setAuxFloat,
  setAuxRatio,
  setSessionToc,
  useApp
} from '../../store/appStore'
import { useUi } from '../../store/uiStore'
import { auxSessionItems } from '../common/auxMenu'
import RenameInput from '../common/RenameInput'
import AuxPane, { type ResizeDir } from './AuxPane'
import TurnItem from './TurnItem'
import Composer from './Composer'

/** 距底部小于该距离视为停在底部，生成过程中跟随新内容 */
const STICK_GAP = 60

const clampRatio = (r: number): number => Math.min(AUX_RATIO.max, Math.max(AUX_RATIO.min, r))

/** 小窗的最小尺寸 */
const FLOAT_MIN = { w: 300, h: 220 }
/** 拖动小窗时鼠标离会话区右边界小于该距离，松开即回到分屏 */
const DOCK_ZONE = 24
/** 拖动超过该距离才算开始拖动（分屏的名字条上单纯点击不变为小窗） */
const DRAG_START = 5

/** 小窗限制在会话区内（会话区变小时随之缩小） */
function fitRect(r: AuxRect, W: number, H: number): AuxRect {
  const w = Math.min(Math.max(r.w, FLOAT_MIN.w), W)
  const h = Math.min(Math.max(r.h, FLOAT_MIN.h), H)
  return {
    w,
    h,
    x: Math.min(Math.max(r.x, 0), Math.max(0, W - w)),
    y: Math.min(Math.max(r.y, 0), Math.max(0, H - h))
  }
}

/** 拖动小窗的某条边或某个角调整大小 */
function resizeRect(s: AuxRect, dir: ResizeDir, dx: number, dy: number, W: number, H: number): AuxRect {
  let l = s.x
  let t = s.y
  let r = s.x + s.w
  let b = s.y + s.h
  if (dir.includes('w')) l = Math.min(Math.max(0, l + dx), r - FLOAT_MIN.w)
  if (dir.includes('e')) r = Math.max(Math.min(W, r + dx), l + FLOAT_MIN.w)
  if (dir.includes('n')) t = Math.min(Math.max(0, t + dy), b - FLOAT_MIN.h)
  if (dir.includes('s')) b = Math.max(Math.min(H, b + dy), t + FLOAT_MIN.h)
  return { x: l, y: t, w: r - l, h: b - t }
}

/** 拖动期间：鼠标样式固定，页面文字不被选中 */
function beginDrag(cursor: string): () => void {
  document.body.classList.add('dragging')
  document.body.style.cursor = cursor
  return () => {
    document.body.classList.remove('dragging')
    document.body.style.cursor = ''
  }
}

export default function ChatView({ sessionId }: { sessionId: string }): React.JSX.Element {
  const session = useApp((s) => s.sessions[sessionId])
  const expanded = useApp((s) => s.expanded[sessionId])
  const busy = useApp((s) => !!s.streams[sessionId])
  const title = useApp((s) => s.tree.sessions.find((m) => m.id === sessionId)?.title ?? '')
  const temporary = useApp((s) => !!s.tree.sessions.find((m) => m.id === sessionId)?.temporary)
  const tocWidth = useApp((s) => s.settings.ui.tocWidth)
  const [renaming, setRenaming] = useState(false)
  /** 拖动分界线过程中的比例（松开后才保存） */
  const [dragRatio, setDragRatio] = useState<number | null>(null)
  /** 拖动或调整小窗过程中的位置和大小，以及是否将回到分屏（松开后才保存） */
  const [live, setLive] = useState<{ rect: AuxRect; dock: boolean } | null>(null)
  /** 会话区（主会话区 + 辅助窗口）的大小，用于把小窗限制在其中 */
  const [box, setBox] = useState({ w: 0, h: 0 })
  const splitRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const lastCount = useRef(0)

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
  }, [session])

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
    const onScroll = (): void => {
      if (dragging) {
        if (gap() < 2) dragAtBottom = true
        else if (el.scrollTop < lastTop - 1) dragAtBottom = false
      } else stick.current = gap() < STICK_GAP
      lastTop = el.scrollTop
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
      // 目录的最大高度按对话区高度计算
      rootRef.current?.style.setProperty('--chat-h', `${el.clientHeight}px`)
      if (stick.current && !dragging) el.scrollTop = el.scrollHeight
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
      ro.disconnect()
      cro.disconnect()
    }
  }, [])

  // 记录会话区大小（先同步量一次，避免有小窗的会话打开时先闪一下分屏）
  useLayoutEffect(() => {
    const el = splitRef.current
    if (!el) return
    const measure = (): void => setBox({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 展开或收起轮次不触发滚动事件，需重新判断是否停在底部
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_GAP
  }, [expanded])

  if (!session) return <div className="chat" ref={rootRef} />

  const turns = session.turns
  const anyExpanded = turns.some((t) => expanded?.[t.id])
  const showToc = !session.hideToc
  const aux = session.aux?.open && session.aux.sessionId ? session.aux : null
  const ratio = dragRatio ?? clampRatio(Number(aux?.ratio) || AUX_RATIO.default)
  const floatRect = live?.rect ?? (aux?.float && box.w > 0 ? fitRect(aux.float, box.w, box.h) : null)
  const floating = !!aux && !!floatRect

  /**
   * 拖动辅助窗口的名字条：分屏时拖出变为小窗，小窗时移动位置；
   * 拖到会话区右边界松开则回到分屏。
   */
  const startMove = (e: React.MouseEvent): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    const split = splitRef.current
    const pane = (e.currentTarget as HTMLElement).closest<HTMLElement>('.aux-pane')
    if (!split || !pane) return
    e.preventDefault()
    const b = split.getBoundingClientRect()
    const p = pane.getBoundingClientRect()
    // 从分屏拖出时小窗的大小：不超过原宽度，高度约为会话区的六成
    const size = floating
      ? { w: p.width, h: p.height }
      : { w: Math.min(p.width, 480), h: Math.max(FLOAT_MIN.h, Math.min(b.height * 0.6, 560)) }
    // 鼠标在小窗中抓住的位置与拖动前对应
    const offX = (e.clientX - p.left) * (size.w / p.width)
    const offY = e.clientY - p.top
    const sx = e.clientX
    const sy = e.clientY
    let end: (() => void) | null = null
    let result: { rect: AuxRect; dock: boolean } | null = null
    const move = (ev: MouseEvent): void => {
      if (!end) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < DRAG_START) return
        end = beginDrag('move')
      }
      const rect = fitRect({ x: ev.clientX - b.left - offX, y: ev.clientY - b.top - offY, ...size }, b.width, b.height)
      result = { rect, dock: ev.clientX >= b.right - DOCK_ZONE }
      setLive(result)
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      end?.()
      if (result) setAuxFloat(sessionId, result.dock ? null : result.rect)
      setLive(null)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  /** 拖动小窗的边或角调整大小 */
  const startResize = (dir: ResizeDir, e: React.MouseEvent): void => {
    if (e.button !== 0 || !floatRect) return
    const split = splitRef.current
    if (!split) return
    e.preventDefault()
    e.stopPropagation()
    const b = split.getBoundingClientRect()
    const start = floatRect
    const sx = e.clientX
    const sy = e.clientY
    const end = beginDrag(getComputedStyle(e.currentTarget).cursor)
    let rect = start
    const move = (ev: MouseEvent): void => {
      rect = resizeRect(start, dir, ev.clientX - sx, ev.clientY - sy, b.width, b.height)
      setLive({ rect, dock: false })
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      end()
      setAuxFloat(sessionId, rect)
      setLive(null)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  /** 拖动主会话区与辅助窗口的分界线（双击恢复默认比例） */
  const startDrag = (e: React.MouseEvent): void => {
    e.preventDefault()
    const box = splitRef.current?.getBoundingClientRect()
    if (!box) return
    document.body.classList.add('resizing')
    let last = ratio
    const move = (ev: MouseEvent): void => {
      last = clampRatio((ev.clientX - box.left) / box.width)
      setDragRatio(last)
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      document.body.classList.remove('resizing')
      setAuxRatio(sessionId, last)
      setDragRatio(null)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <div className="chat-split" ref={splitRef}>
      <div
        className="chat"
        ref={rootRef}
        style={
          { '--toc-w': `${tocWidth}px`, ...(aux && !floating ? { flex: `${ratio} 1 0` } : {}) } as React.CSSProperties
        }
      >
        <div className="chat-toolbar">
          {/* 左右两组等宽，会话名居中 */}
          <div className="chat-toolbar-side">
            {turns.length > 0 && (
              <button
                className="mini-btn"
                onClick={() => setSessionToc(sessionId, !showToc)}
                title={showToc ? '隐藏展开的对话左侧的目录（仅本会话）' : '在展开的对话左侧显示目录（仅本会话）'}
              >
                <TableOfContents size="1em" />
                <span>{showToc ? '隐藏目录' : '显示目录'}</span>
              </button>
            )}
            <button
              className="mini-btn"
              title={aux ? '关闭右侧的辅助窗口' : '在右侧分屏打开一个会话，与本会话对照浏览'}
              onClick={(e) => {
                if (aux) return closeAux(sessionId)
                const r = e.currentTarget.getBoundingClientRect()
                useUi.getState().openMenu(
                  r.left,
                  r.bottom + 4,
                  auxSessionItems(useApp.getState().tree, sessionId, (id) => openAux(sessionId, id))
                )
              }}
            >
              <Columns2 size="1em" />
              <span>{aux ? '关闭辅助窗口' : '打开辅助窗口'}</span>
            </button>
          </div>
          <div className={`chat-toolbar-center${renaming ? ' renaming' : ''}`}>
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
          </div>
          <div className="chat-toolbar-side right">
            {turns.length > 0 && <span className="chat-count">共 {turns.length} 轮对话</span>}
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
            {temporary && (
              <button
                className="mini-btn"
                onClick={() => makeSessionPermanent(sessionId)}
                title="转为正式会话：关闭标签页时不再送入回收站"
              >
                <MessageSquarePlus size="1em" />
                <span>转为正式会话</span>
              </button>
            )}
          </div>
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
                  showToc={showToc}
                />
              ))
            )}
          </div>
        </div>
        <Composer sessionId={sessionId} params={session.params} busy={busy} />
      </div>
      {aux && !floating && (
        <div
          className="resizer aux-resizer"
          title="拖动调整左右占比，双击恢复默认"
          onMouseDown={startDrag}
          onDoubleClick={() => setAuxRatio(sessionId, AUX_RATIO.default)}
        />
      )}
      {/* 分屏与小窗是同一个元素，切换时不重新加载、不丢失滚动位置 */}
      {aux && (
        <AuxPane
          mainId={sessionId}
          auxId={aux.sessionId}
          floating={floating}
          docking={!!live?.dock}
          style={
            floatRect
              ? { left: floatRect.x, top: floatRect.y, width: floatRect.w, height: floatRect.h }
              : { flex: `${1 - ratio} 1 0` }
          }
          onTitleDown={startMove}
          onResizeDown={startResize}
        />
      )}
      {/* 拖到右边界时预览分屏的位置 */}
      {live?.dock && <div className="aux-dock-hint" style={{ left: `${ratio * 100}%` }} />}
    </div>
  )
}
