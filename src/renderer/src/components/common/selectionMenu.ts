import { appendDraft } from '../../lib/drafts'
import { AUX_WINDOW } from '../../store/appStore'
import { showToast, useUi } from '../../store/uiStore'

/** 选中文字后可以右键的地方：展开的提问、回复（包括编辑原始文本时）、会话名 */
const AREAS = '.user-text, .model-msg, .chat-title'
/** 行与行之间的空隙也算在选中的文字上（px） */
const LINE_GAP = 5

const onRange = (range: Range, x: number, y: number): boolean =>
  [...range.getClientRects()].some(
    (r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - LINE_GAP && y <= r.bottom + LINE_GAP
  )

/** 选中的内容中的公式（只选中一部分的也算） */
function mathIn(range: Range): Element[] {
  const at = range.commonAncestorContainer
  const root = at instanceof Element ? at : at.parentElement
  const inside = root?.closest('.katex')
  return inside ? [inside] : [...(root?.querySelectorAll('.katex') ?? [])].filter((k) => range.intersectsNode(k))
}

/**
 * 选中内容的文字，其中的公式换成 LaTeX 原文（直接取得的是同一公式的几份重复内容）：
 * 临时在公式前放入原文并隐藏公式，取得文字后立即复原，不会显示出来
 */
function selectionText(sel: Selection, range: Range, math: Element[]): string {
  if (!math.length) return sel.toString()
  const { startContainer, startOffset, endContainer, endOffset } = range
  const whole = range.cloneRange()
  const first = startContainer.parentElement?.closest('.katex')
  const last = endContainer.parentElement?.closest('.katex')
  if (first) whole.setStartBefore(first)
  if (last) whole.setEndAfter(last)
  sel.removeAllRanges()
  sel.addRange(whole)
  const sources = math.map((k) => {
    const mark = k.closest('.katex-display') ? '$$' : '$'
    const tex = document.createElement('span')
    tex.textContent = mark + (k.querySelector('annotation')?.textContent ?? k.textContent ?? '') + mark
    k.before(tex)
    k.classList.add('as-source')
    return tex
  })
  const text = sel.toString()
  sources.forEach((s) => s.remove())
  math.forEach((k) => k.classList.remove('as-source'))
  sel.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset)
  return text
}

const writeText = (text: string): Promise<void> =>
  navigator.clipboard.writeText(text).catch(() => showToast('复制失败'))

/** 菜单「复制」「置于发送框」（mainId 为发送框所在的会话） */
function openMenu(e: React.MouseEvent, mainId: string, text: string, copy: () => void): void {
  if (!text.trim()) return
  e.preventDefault()
  useUi.getState().openMenu(e.clientX, e.clientY, [
    { label: '复制', onClick: copy },
    {
      label: '置于发送框',
      onClick: () => {
        const trimmed = text.replace(/^\s*\n|\s+$/g, '')
        if (AUX_WINDOW) window.api.auxWindowAction({ type: 'compose', mainId, text: trimmed })
        else appendDraft(mainId, trimmed)
      }
    }
  ])
}

/** 在选中的文字上点右键时打开菜单 */
export function openSelectionMenu(e: React.MouseEvent, mainId: string): void {
  if (!(e.target instanceof Element) || !e.target.closest(AREAS)) return
  if (e.target instanceof HTMLTextAreaElement) {
    const { value, selectionStart, selectionEnd } = e.target
    const text = value.slice(selectionStart, selectionEnd)
    return openMenu(e, mainId, text, () => void writeText(text))
  }
  const sel = window.getSelection()
  if (!sel?.rangeCount || sel.isCollapsed) return
  const range = sel.getRangeAt(0)
  if (!onRange(range, e.clientX, e.clientY)) return
  const math = mathIn(range)
  const raw = selectionText(sel, range, math)
  const text = raw.replace(/\r\n/g, '\n')
  const saved = sel.getRangeAt(0).cloneRange()
  openMenu(e, mainId, text, () => {
    // 与 Ctrl+C 相同（带格式）；含公式时只复制文字，公式为 LaTeX 原文
    const now = window.getSelection()
    if (!math.length && now) {
      now.removeAllRanges()
      now.addRange(saved)
      if (now.toString() === raw && document.execCommand('copy')) return
    }
    void writeText(text)
  })
}
