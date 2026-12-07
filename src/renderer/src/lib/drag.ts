/** 拖动期间：鼠标样式固定，页面文字不被选中；返回结束时调用的函数 */
export function beginDrag(cursor: string): () => void {
  document.body.classList.add('dragging')
  document.body.style.cursor = cursor
  return () => {
    document.body.classList.remove('dragging')
    document.body.style.cursor = ''
  }
}

/** 按住鼠标拖动：move 收到每次移动，松开时调用 up */
export function trackMouse(move: (e: MouseEvent) => void, up: (e: MouseEvent) => void): void {
  const onUp = (e: MouseEvent): void => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', onUp)
    up(e)
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', onUp)
}
