import { useEffect, useLayoutEffect, useRef } from 'react'
import { ChevronsDownUp, ChevronsUpDown, Sparkles } from 'lucide-react'
import { setAllTurns, useApp } from '../../store/appStore'
import TurnItem from './TurnItem'
import Composer from './Composer'

export default function ChatView({ sessionId }: { sessionId: string }): React.JSX.Element {
  const session = useApp((s) => s.sessions[sessionId])
  const expanded = useApp((s) => s.expanded[sessionId])
  const busy = useApp((s) => !!s.streams[sessionId])
  const title = useApp((s) => s.tree.sessions.find((m) => m.id === sessionId)?.title ?? '')
  const scrollRef = useRef<HTMLDivElement>(null)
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
    if (!el) return
    const onScroll = (): void => {
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    // 拖动分割线或缩放窗口时内容重新换行：原本停在底部的保持在底部
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight
    })
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', onScroll)
      ro.disconnect()
    }
  }, [])

  // 展开或收起轮次不触发滚动事件，需重新判断是否停在底部
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
  }, [expanded])

  if (!session) return <div className="chat" />

  const turns = session.turns
  const anyExpanded = turns.some((t) => expanded?.[t.id])

  return (
    <div className="chat">
      <div className="chat-toolbar">
        <span className="chat-title" title={title}>
          {title}
        </span>
        {turns.length > 0 && <span className="chat-count">{turns.length} 轮</span>}
        <div className="spacer" />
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
        <div className="chat-inner">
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
