import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Turn } from '@shared/types'
import { snap } from '../../lib/screenPixel'
import { promptLabel } from '../../lib/turns'
import { useDismiss } from '../../lib/useDismiss'

/**
 * 会话名左侧的「对话目录」：点击后列出本会话所有轮次的提问，点其中一项跳到那一轮。
 * getCurrent 给出打开时正在看的一轮（在列表中高亮）
 */
export default function PromptToc({
  turns,
  getCurrent,
  onPick
}: {
  turns: Turn[]
  getCurrent: () => string | null
  onPick: (turnId: string) => void
}): React.JSX.Element {
  const [current, setCurrent] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, rootRef)

  useEffect(() => {
    if (!open) return
    window.addEventListener('resize', close)
    return () => window.removeEventListener('resize', close)
  }, [open, close])

  // 放在按钮下方，左边对齐，超出窗口时左移；高亮的一项滚动到中间
  useLayoutEffect(() => {
    const list = listRef.current
    const button = rootRef.current?.getBoundingClientRect()
    if (!open || !list || !button) return
    const width = snap(list.getBoundingClientRect().width - 0.02, Math.ceil)
    list.style.width = `${width}px`
    list.style.left = `${snap(Math.max(4, Math.min(button.left, window.innerWidth - width - 4)))}px`
    list.style.top = `${snap(button.bottom + 4)}px`
    const item = list.querySelector<HTMLElement>('.active')
    if (item) list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2
  }, [open])

  const digits = String(turns.length).length
  return (
    <div className="prompt-toc" ref={rootRef}>
      <button
        className="icon-btn prompt-toc-btn"
        title="对话目录"
        aria-expanded={open}
        disabled={!turns.length}
        onClick={() => {
          setCurrent(getCurrent())
          setOpen(!open)
        }}
      >
        <svg viewBox="0 0 46 24" width="1.725em" height="0.9em" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="M3 4h.01M3 12h.01M3 20h.01" strokeWidth="4" strokeLinecap="round" />
          <path d="M11 4h33M11 12h33M11 20h21" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="prompt-toc-list" ref={listRef}>
          {turns.map((t, i) => (
            <button
              key={t.id}
              className={`prompt-toc-item${t.id === current ? ' active' : ''}`}
              onClick={() => {
                close()
                onPick(t.id)
              }}
            >
              <span className="prompt-toc-no" style={{ minWidth: `${digits}ch` }}>
                {i + 1}
              </span>
              <span className="prompt-toc-text">{promptLabel(t)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
