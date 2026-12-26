import { fileSupported } from '@shared/attachments'
import type { Attachment, ChatHistoryItem } from '@shared/types'
import { readAttachment } from '../files'

/** 一条提问的内容片段：文字，或按各厂商格式发送的文件 */
export type Segment = { type: 'text'; text: string } | { type: 'file'; att: Attachment; data: Buffer }

/** 文本文件的内容（去掉 BOM）；接口不接受空文字，空文件给出说明 */
export const fileText = (data: Buffer): string => {
  const text = data.toString('utf8').replace(/^\uFEFF/, '')
  return text.trim() ? text : '（空文件）'
}

/**
 * 按文件的顺序（与发送框中从左到右的顺序一致）排列提问内容，提问文字放在最后：
 *  - 每个文件：先是一句「文件「名称」：」，紧接着是文件本身，模型据此对应文件名；
 *  - 当前模型不支持或已丢失的文件：一句说明。
 * 相邻的文字合并为一段。rules 为厂商的文件规则，见 fileRules。
 */
export async function prepareSegments(sessionId: string, rules: string, item: ChatHistoryItem): Promise<Segment[]> {
  const out: Segment[] = []
  const addText = (text: string): void => {
    if (!text.trim()) return
    const last = out[out.length - 1]
    if (last?.type === 'text') last.text += `\n\n${text}`
    else out.push({ type: 'text', text })
  }
  for (const att of item.files ?? []) {
    if (!fileSupported(rules, att)) {
      addText(`[文件「${att.name}」：当前模型不支持此类文件，未发送]`)
      continue
    }
    const data = await readAttachment(sessionId, att.id)
    if (!data) addText(`[文件「${att.name}」已丢失，未发送]`)
    else {
      addText(`文件「${att.name}」：`)
      out.push({ type: 'file', att, data })
    }
  }
  addText(item.text)
  return out
}
