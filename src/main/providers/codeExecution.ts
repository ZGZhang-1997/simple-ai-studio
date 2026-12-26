import type { ReplyImage } from '@shared/types'

/** 代码块；内容中含有连续反引号时使用更长的围栏 */
export function fence(lang: string, content: string): string {
  const longest = Math.max(2, ...(content.match(/`+/g) ?? []).map((s) => s.length))
  const mark = '`'.repeat(longest + 1)
  return `\n\n${mark}${lang}\n${content.replace(/\n$/, '')}\n${mark}\n\n`
}

/** 运行的代码，显示在思考过程中 */
export const codeNote = (lang: string, code: string, title = '[运行代码]'): string => title + fence(lang, code)

/** 代码的输出，显示在思考过程中 */
export function outputNote(output: string, failed = false): string {
  const title = failed ? '[运行失败]' : '[运行结果]'
  return output.trim() ? title + fence('text', output) : `${title} 无输出`
}

const IMAGE_EXTS: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

/** 能显示在回复中的图片的类型；其他文件返回 undefined */
export const imageType = (name: string): string | undefined =>
  IMAGE_EXTS[/\.(\w+)$/.exec(name)?.[1].toLowerCase() ?? '']

/** 代码生成的文件 */
export interface CodeFile {
  name: string
  /** 图片才有 */
  mimeType?: string
  /** 取回内容 */
  load(signal: AbortSignal): Promise<ArrayBuffer>
}

/** 取回代码画出的图片；其他文件和取不回的图片写一条说明，显示在思考过程中 */
export async function loadCodeFiles(
  files: CodeFile[],
  signal: AbortSignal
): Promise<{ images: ReplyImage[]; notes: string[] }> {
  // 同一张图片可能既是代码的输出，又被回答引用
  const images = new Map<string, ReplyImage>()
  const notes: string[] = []
  for (const { name, mimeType, load } of files) {
    if (!mimeType) {
      notes.push(`[生成文件] ${name}（程序只取回图片）`)
      continue
    }
    try {
      const data = Buffer.from(await load(AbortSignal.any([signal, AbortSignal.timeout(60_000)]))).toString('base64')
      images.set(data, { mimeType, data })
    } catch (e) {
      if (signal.aborted) throw e
      notes.push(`[取回图片失败] ${name}：${e instanceof Error ? e.message : e}`)
    }
  }
  return { images: [...images.values()], notes }
}
