import { useEffect, type RefObject } from 'react'

/** 菜单或窗口打开时，点 ref 以外的地方（不传 ref 时只按 Esc）或按 Esc 关闭；Esc 不再关闭外层的设置窗口 */
export function useDismiss(open: boolean, close: () => void, ref?: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (ref && !ref.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, close, ref])
}
