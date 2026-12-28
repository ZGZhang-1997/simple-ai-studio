/** 取整到屏幕像素：否则两边的距离可能相差一个像素 */
export const snap = (px: number, round = Math.round): number =>
  round(px * window.devicePixelRatio) / window.devicePixelRatio

/** 把一个屏幕像素的大小写入样式变量：--dp 为一个屏幕像素，--line 为 1px 边线实际画出的粗细（浏览器会取整到屏幕像素）。
 *  显示缩放为 125% 等时，按 rem 算出的尺寸常落在半个像素上，画出来相差一个像素；要求严格相等的距离按 --dp 取整 */
export function trackScreenPixel(): void {
  const ratio = window.devicePixelRatio || 1
  const root = document.documentElement.style
  root.setProperty('--dp', `${1 / ratio}px`)
  root.setProperty('--line', `${Math.max(1, Math.floor(ratio + 0.001)) / ratio}px`)
  // 窗口移到另一块屏幕或改变显示缩放后重算
  matchMedia(`(resolution: ${ratio}dppx)`).addEventListener('change', trackScreenPixel, { once: true })
}
