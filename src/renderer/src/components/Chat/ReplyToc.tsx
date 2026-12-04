import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface Item {
  el: HTMLElement
  text: string
  level: number
}

/** 标题的文字（公式只取显示的部分，去掉 KaTeX 附带的 MathML 源码） */
function headingText(h: HTMLElement): string {
  const c = h.cloneNode(true) as HTMLElement
  c.querySelectorAll('.katex-mathml').forEach((n) => n.remove())
  return (c.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** 标题停靠的位置距对话区顶部的距离：停在顶部的提问下方 */
function anchorOffset(turn: HTMLElement): number {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const prompt = turn.querySelector<HTMLElement>('.user-sticky')?.offsetHeight ?? 0
  return 0.6 * rem + prompt + 0.8 * rem
}

/**
 * 回复左侧的目录：由回复 Markdown 中的标题生成。
 * 滚动时高亮当前所在的标题，点击跳转到对应位置。
 */
export default function ReplyToc({
  bodyRef,
  text
}: {
  /** 回复正文（不含思考过程）的容器 */
  bodyRef: React.RefObject<HTMLDivElement | null>
  text: string
}): React.JSX.Element | null {
  const [items, setItems] = useState<Item[]>([])
  const [active, setActive] = useState(-1)
  const navRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  /** 点击跳转后固定高亮被点的那一项，直到用户自己滚动 */
  const lock = useRef(-1)

  // 正文渲染后读取标题（生成过程中随内容更新）
  useLayoutEffect(() => {
    const hs = [...(bodyRef.current?.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6') ?? [])]
    const next = hs.map((el) => ({ el, text: headingText(el), level: Number(el.tagName[1]) }))
    setItems((prev) =>
      prev.length === next.length && prev.every((p, i) => p.el === next[i].el && p.text === next[i].text) ? prev : next
    )
  }, [text, bodyRef])

  // 滚动时高亮当前所在的标题
  useEffect(() => {
    const body = bodyRef.current
    const scroll = body?.closest<HTMLElement>('.chat-scroll')
    const turn = body?.closest<HTMLElement>('.turn')
    if (!body || !scroll || !turn || items.length < 2) return
    let raf = 0
    const update = (): void => {
      raf = 0
      if (lock.current >= 0) return setActive(lock.current)
      const sr = scroll.getBoundingClientRect()
      const line = sr.top + anchorOffset(turn) + 4
      let idx = -1
      items.forEach((it, i) => {
        if (it.el.getBoundingClientRect().top <= line) idx = i
      })
      // 已滚到底、后面的标题到不了判断线时：取已进入视野的最后一个
      const atBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 2
      if (atBottom && turn.getBoundingClientRect().bottom <= sr.bottom + 1) {
        const composer = scroll.parentElement?.querySelector<HTMLElement>('.composer')?.offsetHeight ?? 0
        for (let i = items.length - 1; i > idx; i--) {
          if (items[i].el.getBoundingClientRect().top < sr.bottom - composer) {
            idx = i
            break
          }
        }
      }
      setActive(idx)
    }
    const onScroll = (): void => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    const unlock = (): void => {
      lock.current = -1
      onScroll()
    }
    update()
    scroll.addEventListener('scroll', onScroll, { passive: true })
    scroll.addEventListener('wheel', unlock, { passive: true })
    scroll.addEventListener('mousedown', unlock)
    scroll.addEventListener('keydown', unlock)
    const ro = new ResizeObserver(onScroll)
    ro.observe(body)
    return () => {
      cancelAnimationFrame(raf)
      scroll.removeEventListener('scroll', onScroll)
      scroll.removeEventListener('wheel', unlock)
      scroll.removeEventListener('mousedown', unlock)
      scroll.removeEventListener('keydown', unlock)
      ro.disconnect()
    }
  }, [items, bodyRef])

  // 目录停靠在提问下方：记下这一轮提问的高度
  useEffect(() => {
    const turn = navRef.current?.closest<HTMLElement>('.turn')
    const prompt = turn?.querySelector<HTMLElement>('.user-sticky')
    if (!turn || !prompt) return
    const ro = new ResizeObserver(() => turn.style.setProperty('--prompt-h', `${prompt.offsetHeight}px`))
    ro.observe(prompt)
    return () => ro.disconnect()
  }, [items.length])

  // 高亮项保持在目录的可见范围内（只滚动目录自身）
  useEffect(() => {
    const list = listRef.current?.parentElement
    const li = listRef.current?.children[active] as HTMLElement | undefined
    if (!list || !li) return
    const top = li.offsetTop - list.offsetTop
    if (top < list.scrollTop) list.scrollTop = top
    else if (top + li.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + li.offsetHeight - list.clientHeight
    }
  }, [active])

  if (items.length < 2) return null
  const minLevel = Math.min(...items.map((it) => it.level))

  const go = (i: number): void => {
    const el = items[i].el
    const scroll = el.closest<HTMLElement>('.chat-scroll')
    const turn = el.closest<HTMLElement>('.turn')
    if (!scroll || !turn) return
    const top = scroll.scrollTop + el.getBoundingClientRect().top - scroll.getBoundingClientRect().top
    lock.current = i
    setActive(i)
    scroll.scrollTo({ top: top - anchorOffset(turn), behavior: 'smooth' })
  }

  return (
    <nav className="toc" ref={navRef} aria-label="目录">
      <div className="toc-inner">
        <div className="toc-title">目录</div>
        <ul className="toc-list" ref={listRef}>
          {items.map((it, i) => (
            <li key={i}>
              <button
                className={`toc-item${i === active ? ' active' : ''}`}
                style={{ paddingLeft: `${0.6 + (it.level - minLevel) * 0.85}rem` }}
                title={it.text}
                onClick={() => go(i)}
              >
                {it.text}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  )
}
