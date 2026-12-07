import type { AuxRect } from './types'

/** 小窗四边和四角的拖动条 */
export type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

/** 小窗的最小尺寸 */
export const AUX_MIN = { w: 300, h: 220 }

/** 拖动小窗的某条边或某个角调整大小（屏幕坐标）：缩到最小尺寸时对边不动 */
export function resizeRect(s: AuxRect, dir: ResizeDir, dx: number, dy: number): AuxRect {
  let l = s.x
  let t = s.y
  let r = s.x + s.w
  let b = s.y + s.h
  if (dir.includes('w')) l = Math.min(l + dx, r - AUX_MIN.w)
  if (dir.includes('e')) r = Math.max(r + dx, l + AUX_MIN.w)
  if (dir.includes('n')) t = Math.min(t + dy, b - AUX_MIN.h)
  if (dir.includes('s')) b = Math.max(b + dy, t + AUX_MIN.h)
  return { x: l, y: t, w: r - l, h: b - t }
}
