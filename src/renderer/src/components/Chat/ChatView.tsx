import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Columns2,
  LoaderCircle,
  MessageSquarePlus,
  Pencil,
  Sparkles,
  TableOfContents,
  WandSparkles
} from 'lucide-react'
import { AUX_RATIO } from '@shared/defaults'
import {
  closeAux,
  makeSessionPermanent,
  openAux,
  renameSession,
  setAllTurns,
  beginAuxWindowDrag,
  setAuxRatio,
  setSessionToc,
  showOnlyTurn,
  suggestTitle,
  useApp
} from '../../store/appStore'
import { useUi } from '../../store/uiStore'
import { auxSessionItems } from '../common/auxMenu'
import { openSelectionMenu } from '../common/selectionMenu'
import RenameInput from '../common/RenameInput'
import { beginDrag, trackMouse } from '../../lib/drag'
import { useFitRow } from '../../lib/useFitRow'
import AuxPane from './AuxPane'
import PromptToc from './PromptToc'
import TurnItem from './TurnItem'
import Composer from './Composer'

/** 距底部小于该距离视为停在底部，生成过程中跟随新内容 */
const STICK_GAP = 60

const clampRatio = (r: number): number => Math.min(AUX_RATIO.max, Math.max(AUX_RATIO.min, r))

/** 拖动超过该距离才算开始拖动（分屏的名字条上单纯点击不变为小窗） */
const DRAG_START = 5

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
  /** 正从分屏拖出小窗，或小窗被拖到会话区右边界（显示分屏预览） */
  const draggingOut = useApp((s) => s.auxWinDrag === sessionId)
  const dockHint = useApp((s) => s.auxDockHint)
  const naming = useApp((s) => !!s.naming[sessionId])
  const splitRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const lastCount = useRef(0)
  /** 从「对话目录」跳到的一轮：图表等陆续显示使内容变高时，保持它的提问在顶部，直到用户自己操作 */
  const held = useRef<string | null>(null)

  /** 把跳到的一轮滚动到顶部（上方留出两轮之间的空隙）；没有时返回 false */
  const scrollToHeld = (): boolean => {
    const el = scrollRef.current
    const turn = held.current && el?.querySelector(`[data-turn="${CSS.escape(held.current)}"]`)
    if (!el || !turn || !innerRef.current) return false
    const gap = parseFloat(getComputedStyle(innerRef.current).rowGap)
    el.scrollTop += turn.getBoundingClientRect().top - el.getBoundingClientRect().top - gap
    return true
  }

  /** 内容或高度变化后调整滚动位置：原本停在底部的保持在底部（编辑原始文本时除外） */
  const follow = (): void => {
    const el = scrollRef.current
    if (!el || scrollToHeld()) return
    if (stick.current && !el.querySelector('.raw-edit')) el.scrollTop = el.scrollHeight
  }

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
    if (n > lastCount.current) {
      stick.current = true
      held.current = null
    }
    lastCount.current = n
    follow()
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
    const release = (): void => {
      held.current = null
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    el.addEventListener('mousedown', onDown)
    window.addEventListener('mouseup', onUp)
    el.addEventListener('wheel', release, { passive: true })
    el.addEventListener('mousedown', release)
    window.addEventListener('keydown', release, true)
    // 拖动分割线、缩放窗口、图表渲染完成等使内容高度变化时：原本停在底部的保持在底部
    const ro = new ResizeObserver(() => {
      // 目录的最大高度按对话区高度计算
      rootRef.current?.style.setProperty('--chat-h', `${el.clientHeight}px`)
      if (!dragging) follow()
    })
    ro.observe(el)
    if (inner) ro.observe(inner)
    // 发送框浮在对话区上，对话区底部留出它的高度；发送框变高时停在底部的保持在底部
    const root = rootRef.current
    const composer = root?.querySelector<HTMLElement>('.composer')
    const cro = new ResizeObserver(() => {
      if (!root || !composer) return
      root.style.setProperty('--composer-h', `${composer.offsetHeight}px`)
      if (!dragging) follow()
    })
    if (composer) cro.observe(composer)
    return () => {
      el.removeEventListener('scroll', onScroll)
      el.removeEventListener('mousedown', onDown)
      window.removeEventListener('mouseup', onUp)
      el.removeEventListener('wheel', release)
      el.removeEventListener('mousedown', release)
      window.removeEventListener('keydown', release, true)
      ro.disconnect()
      cro.disconnect()
    }
  }, [])

  // 告诉主进程会话区的位置：小窗拖到其右边界时回到分屏
  useEffect(() => {
    const el = splitRef.current
    if (!el) return
    const report = (): void => {
      const r = el.getBoundingClientRect()
      window.api.auxWindowDockArea({ x: r.left, y: r.top, w: r.width, h: r.height })
    }
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 展开或收起轮次不触发滚动事件，需重新判断是否停在底部
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (scrollToHeld()) stick.current = false
    else if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_GAP
  }, [expanded])

  const toolbarRef = useRef<HTMLDivElement>(null)
  // 会话名和按钮放不下时：1 级按钮只留图标，2 级再隐去轮数
  useFitRow(toolbarRef, 2, [title, temporary, session?.turns.length, session?.hideToc, session?.aux, expanded])

  if (!session) return <div className="chat" ref={rootRef} />

  const turns = session.turns
  const hasQuestion = turns.some((t) => t.user.text.trim())
  const anyExpanded = turns.some((t) => expanded?.[t.id])
  const showToc = !session.hideToc
  const aux = session.aux?.open && session.aux.sessionId ? session.aux : null
  const ratio = dragRatio ?? clampRatio(Number(aux?.ratio) || AUX_RATIO.default)
  /** 辅助窗口为小窗（独立的系统窗口，主会话区占满宽度） */
  const floating = !!aux && (!!aux.float || draggingOut)

  /** 正在看的一轮：展开的轮次中，在对话区里露出最多的 */
  const visibleTurn = (): string | null => {
    const el = scrollRef.current
    if (!el) return null
    const box = el.getBoundingClientRect()
    let most = 0
    let id: string | null = null
    for (const turn of el.querySelectorAll<HTMLElement>('.turn:not(.collapsed)')) {
      const r = turn.getBoundingClientRect()
      const height = Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top)
      if (height > most) {
        most = height
        id = turn.dataset.turn ?? null
      }
    }
    return id
  }

  /**
   * 拖动分屏辅助窗口的名字条：拖出后变为小窗（独立的系统窗口），随鼠标在整个屏幕上移动；
   * 松开时若在会话区右边界则仍为分屏（由主进程判断后告知）。
   */
  const startMove = (e: React.MouseEvent): void => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    const split = splitRef.current
    const pane = (e.currentTarget as HTMLElement).closest<HTMLElement>('.aux-pane')
    if (!split || !pane) return
    e.preventDefault()
    const b = split.getBoundingClientRect()
    const p = pane.getBoundingClientRect()
    // 小窗的大小：不超过原宽度，高度约为会话区的六成
    const size = { w: Math.min(p.width, 480), h: Math.max(220, Math.min(b.height * 0.6, 560)) }
    // 鼠标在小窗中抓住的位置与拖动前对应
    const offX = (e.clientX - p.left) * (size.w / p.width)
    const offY = e.clientY - p.top
    const sx = e.screenX
    const sy = e.screenY
    let end: (() => void) | null = null
    trackMouse(
      (ev) => {
        if (!end) {
          if (Math.hypot(ev.screenX - sx, ev.screenY - sy) < DRAG_START) return
          end = beginDrag('move')
          beginAuxWindowDrag(sessionId)
        }
        const rect = { x: ev.screenX - offX, y: ev.screenY - offY, ...size }
        window.api.auxWindowDrag({ mainId: sessionId, phase: 'move', rect, cursor: { x: ev.screenX, y: ev.screenY } })
      },
      () => {
        if (!end) return
        end()
        window.api.auxWindowDrag({ mainId: sessionId, phase: 'end' })
      }
    )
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
        onContextMenu={(e) => openSelectionMenu(e, sessionId)}
        style={
          { '--toc-w': `${tocWidth}px`, ...(aux && !floating ? { flex: `${ratio} 1 0` } : {}) } as React.CSSProperties
        }
      >
        <div className="chat-toolbar" ref={toolbarRef}>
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
                <PromptToc
                  turns={turns}
                  getCurrent={visibleTurn}
                  onPick={(id) => {
                    held.current = id
                    showOnlyTurn(sessionId, id)
                  }}
                />
                <span className="chat-title" title={title}>
                  {title}
                </span>
                <button className="icon-btn chat-rename-btn" title="重命名会话" onClick={() => setRenaming(true)}>
                  <Pencil size="0.9em" />
                </button>
                <button
                  className="icon-btn chat-name-ai-btn"
                  title={
                    naming ? '正在自动生成会话名…' : hasQuestion ? '自动生成会话名' : '还没有提问，无法自动生成会话名'
                  }
                  disabled={naming || !hasQuestion}
                  onClick={() => void suggestTitle(sessionId)}
                >
                  {naming ? <LoaderCircle size="0.9em" className="spin" /> : <WandSparkles size="0.9em" />}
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
          <div className={`chat-inner${turns.length === 0 ? ' empty' : ''}`} ref={innerRef}>
            {turns.length === 0 ? (
              <div className="chat-empty">
                <div className="chat-empty-title">
                  <Sparkles size="2rem" />
                  <span>有什么可以帮您的？</span>
                  <div className="chat-empty-sub">当前模型：{session.params.model}</div>
                </div>
              </div>
            ) : (
              turns.map((t) => (
                <TurnItem
                  key={t.id}
                  sessionId={sessionId}
                  turn={t}
                  expanded={!!expanded?.[t.id]}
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
      {aux && !floating && (
        <AuxPane
          mainId={sessionId}
          auxId={aux.sessionId}
          style={{ flex: `${1 - ratio} 1 0` }}
          onTitleDown={startMove}
        />
      )}
      {/* 小窗拖到会话区右边界时预览分屏的位置 */}
      {floating && dockHint && <div className="aux-dock-hint" style={{ left: `${ratio * 100}%` }} />}
    </div>
  )
}
