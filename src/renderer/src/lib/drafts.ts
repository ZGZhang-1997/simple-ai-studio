import type { PendingFile } from '@shared/types'

/** 各会话未发送的草稿和选好的文件（切换标签时保留） */
export const drafts = new Map<string, string>()
export const draftFiles = new Map<string, PendingFile[]>()

/** 正在显示的发送框，按会话 ID 索引 */
const composers = new Map<string, (text: string) => void>()

/** 发送框显示期间接收 appendDraft 放入的文字；返回取消函数 */
export function onAppendDraft(sessionId: string, add: (text: string) => void): () => void {
  composers.set(sessionId, add)
  return () => {
    if (composers.get(sessionId) === add) composers.delete(sessionId)
  }
}

/** 接在原有文字的后面，另起一行 */
export const joinDraft = (old: string, text: string): string => (old && !old.endsWith('\n') ? `${old}\n` : old) + text

/** 把文字放到会话的发送框中，原有的文字保留在前面 */
export function appendDraft(sessionId: string, text: string): void {
  const add = composers.get(sessionId)
  if (add) add(text)
  else drafts.set(sessionId, joinDraft(drafts.get(sessionId) ?? '', text))
}
