import type { Turn } from '@shared/types'

/** 收起的一轮和「对话目录」中显示的提问；只发送了文件时为文件名 */
export const promptLabel = (t: Turn): string =>
  t.user.text.trim() ? t.user.text : (t.user.files ?? []).map((f) => f.name).join('、')
