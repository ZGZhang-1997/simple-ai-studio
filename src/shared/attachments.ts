import type { Attachment, AttachmentKind } from './types'

type ProviderId = 'gemini' | 'deepseek' | 'claude' | 'gpt'

/**
 * 可发送的文件类型（按扩展名）。表中没有的扩展名，内容是 UTF-8 文本时按文本文件发送。
 *  - text / image / pdf / audio / video：Gemini 以内嵌数据发送（文本文件按 text/plain）
 *  - text / image / pdf / office：DeepSeek 图片以内嵌数据发送，文本文件和文档先上传到其文件接口再引用
 *  - text / image / pdf：Claude 图片和 PDF 以内嵌数据发送，文本文件的内容直接写在提问中
 *  - text / image / pdf / office：GPT 图片和文档以内嵌数据发送，文本文件的内容直接写在提问中
 */
export const FILE_TYPES: Record<string, { mimeType: string; kind: AttachmentKind }> = {
  png: { mimeType: 'image/png', kind: 'image' },
  jpg: { mimeType: 'image/jpeg', kind: 'image' },
  jpeg: { mimeType: 'image/jpeg', kind: 'image' },
  webp: { mimeType: 'image/webp', kind: 'image' },
  gif: { mimeType: 'image/gif', kind: 'image' },
  heic: { mimeType: 'image/heic', kind: 'image' },
  heif: { mimeType: 'image/heif', kind: 'image' },
  pdf: { mimeType: 'application/pdf', kind: 'pdf' },
  doc: { mimeType: 'application/msword', kind: 'office' },
  docx: { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'office' },
  ppt: { mimeType: 'application/vnd.ms-powerpoint', kind: 'office' },
  pptx: { mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'office' },
  wav: { mimeType: 'audio/wav', kind: 'audio' },
  mp3: { mimeType: 'audio/mp3', kind: 'audio' },
  aiff: { mimeType: 'audio/aiff', kind: 'audio' },
  aac: { mimeType: 'audio/aac', kind: 'audio' },
  ogg: { mimeType: 'audio/ogg', kind: 'audio' },
  flac: { mimeType: 'audio/flac', kind: 'audio' },
  mp4: { mimeType: 'video/mp4', kind: 'video' },
  mpeg: { mimeType: 'video/mpeg', kind: 'video' },
  mpg: { mimeType: 'video/mpeg', kind: 'video' },
  mov: { mimeType: 'video/mov', kind: 'video' },
  avi: { mimeType: 'video/avi', kind: 'video' },
  flv: { mimeType: 'video/x-flv', kind: 'video' },
  webm: { mimeType: 'video/webm', kind: 'video' },
  wmv: { mimeType: 'video/wmv', kind: 'video' },
  '3gp': { mimeType: 'video/3gpp', kind: 'video' }
}

/** 单个文件的大小上限（字节） */
export const FILE_LIMITS: Record<AttachmentKind, number> = {
  text: 5 * 1024 * 1024,
  image: 20 * 1024 * 1024,
  pdf: 50 * 1024 * 1024,
  office: 50 * 1024 * 1024,
  audio: 50 * 1024 * 1024,
  video: 50 * 1024 * 1024
}

/** 各厂商能接收的图片格式 */
const IMAGE_TYPES: Record<ProviderId, string[]> = {
  gemini: ['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'],
  deepseek: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  claude: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  gpt: ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
}

const KINDS: Record<ProviderId, AttachmentKind[]> = {
  gemini: ['text', 'image', 'pdf', 'audio', 'video'],
  deepseek: ['text', 'image', 'pdf', 'office'],
  claude: ['text', 'image', 'pdf'],
  gpt: ['text', 'image', 'pdf', 'office']
}

/** 当前模型厂商能否接收该文件 */
export function fileSupported(providerId: string, f: Pick<Attachment, 'kind' | 'mimeType'>): boolean {
  const id = providerId as ProviderId
  if (!KINDS[id]?.includes(f.kind)) return false
  return f.kind !== 'image' || IMAGE_TYPES[id].includes(f.mimeType)
}

/** 各厂商支持的文件说明（提示用） */
export const SUPPORTED_TEXT: Record<ProviderId, string> = {
  gemini: '文本文件、图片（PNG、JPEG、WebP、HEIC）、PDF、音频、视频',
  deepseek: '文本文件、图片（PNG、JPEG、WebP、GIF）、PDF、Word、PowerPoint',
  claude: '文本文件、图片（PNG、JPEG、WebP、GIF）、PDF',
  gpt: '文本文件、图片（PNG、JPEG、WebP、GIF）、PDF、Word、PowerPoint'
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
