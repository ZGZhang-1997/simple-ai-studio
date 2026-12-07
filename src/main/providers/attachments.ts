import { fileSupported, textFileBlock } from '@shared/attachments'
import type { Attachment, ChatHistoryItem } from '@shared/types'
import { readAttachment } from '../files'

/** 一条提问附带的文件：文本文件和说明并入提问文字，其余文件按各厂商的格式另行发送 */
export interface PreparedFiles {
  /** 提问文字（前面加上文本文件的内容和无法发送的文件的说明） */
  text: string
  binaries: { att: Attachment; data: Buffer }[]
}

export async function prepareFiles(
  sessionId: string,
  providerId: string,
  item: ChatHistoryItem
): Promise<PreparedFiles> {
  const texts: string[] = []
  const binaries: PreparedFiles['binaries'] = []
  for (const att of item.files ?? []) {
    if (!fileSupported(providerId, att)) {
      texts.push(`[文件「${att.name}」：当前模型不支持此类文件，未发送]`)
      continue
    }
    const data = await readAttachment(sessionId, att.id)
    if (!data) texts.push(`[文件「${att.name}」已丢失，未发送]`)
    else if (att.kind === 'text') texts.push(textFileBlock(att.name, data.toString('utf8')))
    else binaries.push({ att, data })
  }
  return { text: [...texts, item.text].filter((t) => t.trim()).join('\n\n'), binaries }
}
