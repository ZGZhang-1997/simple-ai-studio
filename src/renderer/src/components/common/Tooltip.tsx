import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** 鼠标停留多久后显示提示 */
const SHOW_DELAY = 500
/** 提示显示在鼠标下方的距离 */
const OFFSET_Y = 20

/** 提示已说出按钮的名称（名称中的字都依次出现），如「隐藏目录」与「隐藏展开的对话左侧的目录」 */
function says(tip: string, name: string): boolean {
  let i = 0
  for (const ch of tip) if (ch === name[i]) i++
  return i === name.length
}

/** 会话区较窄时按钮只显示图标、下拉框的文字被省略：提示中补上看不到的文字 */
function withLabel(el: HTMLElement, tip: string): string {
  const chip = el.querySelector<HTMLElement>('.chip-label')
  const label = chip ?? el.querySelector<HTMLElement>(':scope > span')
  const text = label?.textContent
  if (!label || !text || says(tip, text)) return tip
  if (getComputedStyle(label).display === 'none') return chip ? `${tip}：${text}` : `${text}：${tip}`
  return chip && chip.scrollWidth > chip.clientWidth ? `${tip}：${text}` : tip
}

/**
 * 代替系统的悬停提示（title）：系统提示用系统字体显示，非中文系统中汉字可能取到日文字体、字形不对。
 * 鼠标移到带 title 的元素上时，把 title 暂存到 data-tip（不再触发系统提示），由页面自己显示。
 */
export default function TooltipLayer(): React.JSX.Element | null {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => {
    let el: HTMLElement | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let mouse = { x: 0, y: 0 }
    // 悬停期间元素的 title 被重新设置（如按钮状态变化）：再次暂存，并更新正在显示的提示
    const observer = new MutationObserver(() => {
      if (!el) return
      const t = el.getAttribute('title')
      if (t === null) return
      el.dataset.tip = t
      el.removeAttribute('title')
      const text = withLabel(el, t)
      setTip((cur) => (cur ? { ...cur, text } : cur))
    })

    const release = (): void => {
      clearTimeout(timer)
      observer.disconnect()
      if (el && el.dataset.tip !== undefined) {
        if (!el.hasAttribute('title')) el.setAttribute('title', el.dataset.tip)
        delete el.dataset.tip
      }
      el = null
      setTip(null)
    }

    const schedule = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const text = el?.dataset.tip
        if (el && text) setTip({ text: withLabel(el, text), x: mouse.x, y: mouse.y })
      }, SHOW_DELAY)
    }

    const onOver = (e: MouseEvent): void => {
      mouse = { x: e.clientX, y: e.clientY }
      const over = e.target instanceof Element ? e.target : null
      // 展开的下拉列表中不显示下拉框本身的提示
      const target = over?.closest('option, optgroup')
        ? null
        : (over?.closest<HTMLElement>('[title],[data-tip]') ?? null)
      if (target === el) return
      release()
      const t = target?.getAttribute('title')
      if (!target || !t) return
      el = target
      el.dataset.tip = t
      el.removeAttribute('title')
      observer.observe(el, { attributes: true, attributeFilter: ['title'] })
      schedule()
    }
    const onMove = (e: MouseEvent): void => {
      mouse = { x: e.clientX, y: e.clientY }
    }
    // 移出窗口
    const onOut = (e: MouseEvent): void => {
      if (!e.relatedTarget) release()
    }
    // 点击、滚动、按键时收起，直到鼠标移到别的元素上
    const hide = (): void => {
      clearTimeout(timer)
      setTip(null)
    }

    document.addEventListener('mouseover', onOver, true)
    document.addEventListener('mousemove', onMove, true)
    document.addEventListener('mouseout', onOut, true)
    document.addEventListener('mousedown', hide, true)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('wheel', hide, { capture: true, passive: true })
    window.addEventListener('blur', release)
    return () => {
      release()
      document.removeEventListener('mouseover', onOver, true)
      document.removeEventListener('mousemove', onMove, true)
      document.removeEventListener('mouseout', onOut, true)
      document.removeEventListener('mousedown', hide, true)
      document.removeEventListener('keydown', hide, true)
      document.removeEventListener('wheel', hide, true)
      window.removeEventListener('blur', release)
    }
  }, [])

  // 放在鼠标下方，超出窗口时移回窗口内（下方放不下时放到鼠标上方）
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!tip || !box) return setPos(null)
    const { width, height } = box.getBoundingClientRect()
    const vw = document.documentElement.clientWidth
    const vh = document.documentElement.clientHeight
    const left = Math.max(4, Math.min(tip.x - 8, vw - width - 4))
    let top = tip.y + OFFSET_Y
    if (top + height > vh - 4) top = Math.max(4, tip.y - height - 8)
    setPos({ left, top })
  }, [tip])

  if (!tip) return null
  return (
    <div
      ref={boxRef}
      className="tooltip"
      role="tooltip"
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
    >
      {tip.text}
    </div>
  )
}
