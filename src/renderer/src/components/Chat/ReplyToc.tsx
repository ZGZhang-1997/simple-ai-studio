import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TOC_WIDTH } from '@shared/defaults'
import { setTocWidth } from '../../store/appStore'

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

/** 列表项或段落开头的加粗文字（如「1. **Mermaid**（最主流）」中的 Mermaid）；不是加粗开头时为 null */
function leadingBold(li: HTMLElement): HTMLElement | null {
  let node: Node | null = li.firstChild
  for (;;) {
    while (node && node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) node = node.nextSibling
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return null
    const el = node as HTMLElement
    if (el.tagName === 'P') node = el.firstChild
    else if (el.tagName === 'INPUT')
      node = el.nextSibling // 任务列表的复选框
    else return el.tagName === 'STRONG' || el.tagName === 'B' ? el : null
  }
}

/**
 * 汉字或阿拉伯数字序号开头的文字：一、 / （一） / 第一章 / 1. / 1、 / (1) / 1.2 xxx
 */
const NUMBERED =
  /^(?:第[一二三四五六七八九十百零〇\d]+[章节部分步条篇]|[一二三四五六七八九十百零〇]+[、.．]|[（(][一二三四五六七八九十百零〇\d]+[)）]|\d+(?:\.\d+)*[、.．)）]|\d+(?:\.\d+)+\s)/

/**
 * 目录条目：
 *  - 所有 Markdown 标题（h1–h6）；
 *  - 最外层有序列表中以加粗文字开头的项（如「1. **Mermaid**（最主流）」）；
 *  - 最外层无序列表项或段落，开头的加粗文字带汉字/阿拉伯数字序号（如「**一、安装方法**」）。
 * 没有序号的加粗项（如「**主要优势：**」下的「**极简 API**」）不收入。
 * 加粗项的层级在其上方标题之下一级。
 */
const ENTRY_SELECTOR = [
  'h1, h2, h3, h4, h5, h6',
  ':scope > .markdown > ol > li',
  ':scope > .markdown > ul > li',
  ':scope > .markdown > p'
].join(', ')

function readEntries(body: HTMLElement): Item[] {
  const out: Item[] = []
  let headingLevel = 0
  for (const el of body.querySelectorAll<HTMLElement>(ENTRY_SELECTOR)) {
    if (/^H\d$/.test(el.tagName)) {
      headingLevel = Number(el.tagName[1])
      out.push({ el, text: headingText(el), level: headingLevel })
      continue
    }
    const bold = leadingBold(el)
    if (!bold) continue
    let text = headingText(bold).replace(/[:：]\s*$/, '')
    const list = el.parentElement
    if (el.tagName === 'LI' && list?.tagName === 'OL') {
      const start = Number(list.getAttribute('start') ?? 1)
      text = `${start + [...list.children].indexOf(el)}. ${text}`
    } else if (!NUMBERED.test(text)) continue
    if (text) out.push({ el, text, level: headingLevel + 1 })
  }
  return out
}

/** 标题停靠的位置距对话区顶部的距离：停在顶部的提问下方 */
function anchorOffset(turn: HTMLElement): number {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const prompt = turn.querySelector<HTMLElement>('.user-sticky')?.offsetHeight ?? 0
  // 提问停在顶部时上移 1px（与 CSS 的 --sticky-top 一致）
  return -1 + prompt + 0.8 * rem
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
  const [resizing, setResizing] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const [active, setActive] = useState(-1)
  const navRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  /** 点击跳转后固定高亮被点的那一项，直到用户自己滚动 */
  const lock = useRef(-1)

  // 正文渲染后读取目录条目（生成过程中随内容更新）
  useLayoutEffect(() => {
    const next = bodyRef.current ? readEntries(bodyRef.current) : []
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

  /** 拖动目录右侧调整宽度（所有会话共用） */
  const startResize = (e: React.MouseEvent): void => {
    e.preventDefault()
    const startX = e.clientX
    const startW = navRef.current?.offsetWidth ?? TOC_WIDTH.default
    setResizing(true)
    document.body.classList.add('resizing')
    const move = (ev: MouseEvent): void => setTocWidth(startW + ev.clientX - startX)
    const up = (): void => {
      setResizing(false)
      document.body.classList.remove('resizing')
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <nav className="toc" ref={navRef} aria-label="目录">
      <div
        className={`toc-resizer${resizing ? ' active' : ''}`}
        title="拖动调整目录宽度，双击恢复默认"
        onMouseDown={startResize}
        onDoubleClick={() => setTocWidth(TOC_WIDTH.default)}
      />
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
