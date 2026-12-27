import { useLayoutEffect, useRef } from 'react'
import { useUi } from '../../store/uiStore'

/** 会话区的中线、发送框靠上一点；没有发送框，或打开着设置等窗口时，用样式中的默认位置（窗口底部的中间） */
function place(el: HTMLElement): void {
  const box = document.querySelector('.overlay') ? null : document.querySelector('.composer')?.firstElementChild
  const r = box?.getBoundingClientRect()
  el.style.left = r ? `${(r.left + r.right) / 2}px` : ''
  el.style.bottom = r ? `calc(${window.innerHeight - r.top}px + 0.75rem)` : ''
  el.style.maxWidth = r ? `${r.width}px` : ''
}

export default function Toast(): React.JSX.Element | null {
  const toast = useUi((s) => s.toast)
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    place(el)
    // 显示期间发送框变高、侧边栏或窗口改变大小时跟着移动
    const composer = document.querySelector('.composer')
    if (!composer) return
    const ro = new ResizeObserver(() => place(el))
    ro.observe(composer)
    return () => ro.disconnect()
  }, [toast?.id])

  if (!toast) return null
  return (
    <div key={toast.id} ref={ref} className="toast">
      {toast.text}
    </div>
  )
}
