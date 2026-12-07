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
import type { Tree } from '@shared/types'
import {
  childEntries,
  closeAux,
  makeSessionPermanent,
  openAux,
  renameSession,
  setAllTurns,
  setAuxRatio,
  setSessionToc,
  useApp
} from '../../store/appStore'
import { useUi, type MenuItem } from '../../store/uiStore'
import RenameInput from '../common/RenameInput'
import AuxPane from './AuxPane'
import TurnItem from './TurnItem'
import Composer from './Composer'

/** 距底部小于该距离视为停在底部，生成过程中跟随新内容 */
const STICK_GAP = 60

/** 选择辅助窗口中的会话：先是「本会话」，其余按文件夹逐级弹出 */
function auxMenu(tree: Tree, mainId: string): MenuItem[] {
  const build = (parent: string | null): MenuItem[] =>
    childEntries(tree, parent).map((e) => {
      if (e.kind === 'session') return { label: e.item.title, onClick: () => openAux(mainId, e.item.id) }
      const sub = build(e.item.id)
      return { label: e.item.name, children: sub.length ? sub : [{ label: '（没有会话）', disabled: true }] }
    })
  return [{ label: '本会话', onClick: () => openAux(mainId, mainId) }, { separator: true }, ...build(null)]
}

const clampRatio = (r: number): number => Math.min(AUX_RATIO.max, Math.max(AUX_RATIO.min, r))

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
        style={{ '--toc-w': `${tocWidth}px`, ...(aux ? { flex: `${ratio} 1 0` } : {}) } as React.CSSProperties}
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
                useUi.getState().openMenu(r.left, r.bottom + 4, auxMenu(useApp.getState().tree, sessionId))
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
      {aux && (
        <>
          <div
            className="resizer aux-resizer"
            title="拖动调整左右占比，双击恢复默认"
            onMouseDown={startDrag}
            onDoubleClick={() => setAuxRatio(sessionId, AUX_RATIO.default)}
          />
          <AuxPane mainId={sessionId} auxId={aux.sessionId} style={{ flex: `${1 - ratio} 1 0` }} />
        </>
      )}
    </div>
  )
}
