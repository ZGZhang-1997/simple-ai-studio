import { useLayoutEffect, type DependencyList, type RefObject } from 'react'

/** 这一行的内容都在右边界以内 */
function fits(row: HTMLElement): boolean {
  const style = getComputedStyle(row)
  const right = row.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth)
  return [...row.children].every((c) => c.getBoundingClientRect().right <= right + 0.05)
}

/**
 * 一行放不下时逐级改用更窄的样式（先去掉按钮的文字，只留图标）：从 0 级开始试，把放得下的第一级写到 data-fit，
 * 都放不下时为 levels。各级的样式见 app.css；测量时带有 data-measuring，此时名称不省略、不压缩。
 * deps 为影响这一行内容的数据，宽度和字号的变化自动处理
 */
export function useFitRow(ref: RefObject<HTMLElement | null>, levels: number, deps: DependencyList): void {
  useLayoutEffect(() => {
    const row = ref.current
    if (!row) return
    const fit = (): void => {
      row.dataset.measuring = ''
      let level = 0
      for (; level < levels; level++) {
        row.dataset.fit = String(level)
        if (fits(row)) break
      }
      row.dataset.fit = String(level)
      delete row.dataset.measuring
    }
    // 开始观察时也会执行一次；在显示之前执行，不会闪烁
    const ro = new ResizeObserver(fit)
    fit()
    ro.observe(row)
    return () => ro.disconnect()
  }, deps)
}
