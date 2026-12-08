/**
 * 解析 Google AI Studio 中「Copy as markdown」复制的会话：
 *
 *   # 会话标题
 *
 *   ---
 *
 *   ## You
 *
 *   提问
 *
 *   ---
 *
 *   ## AI Studio
 *
 *   回答（其中也可能有 --- 分隔线和 ### 标题）
 *
 * 复制的内容只有提问和回答，没有思考过程、所用模型、时间和联网搜索的来源。
 */
export interface ImportedChat {
  title: string
  /** model 为空表示这次提问没有回答 */
  turns: { user: string; model: string }[]
}

const USER_HEAD = /^##\s+(?:You|User|用户|你)\s*$/i
const MODEL_HEAD = /^##\s+(?:AI Studio|Model|Gemini|模型)\s*$/i
const RULE = /^\s{0,3}(?:-\s*){3,}$/
const FENCE = /^\s{0,3}(`{3,}|~{3,})/

/** 去掉首尾的空行，以及结尾的分隔线（各段之间的 ---） */
function trimSection(lines: string[]): string {
  let a = 0
  let b = lines.length
  const blank = (i: number): boolean => !lines[i].trim()
  for (;;) {
    while (a < b && blank(a)) a++
    while (b > a && blank(b - 1)) b--
    if (b > a && RULE.test(lines[b - 1])) b--
    else break
  }
  return lines.slice(a, b).join('\n')
}

/** 无法识别（没有「## You」或「## AI Studio」）时返回 null */
export function parseAiStudioMarkdown(markdown: string): ImportedChat | null {
  const lines = markdown.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')
  const heads: { line: number; role: 'user' | 'model' }[] = []
  let fence: string | null = null
  let prev = '' // 上一个非空行
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const f = FENCE.exec(line)
    if (f) {
      // 代码块中的「## You」等不是分段
      if (!fence) fence = f[1]
      else if (f[1][0] === fence[0] && f[1].length >= fence.length && !line.trim().slice(f[1].length).trim())
        fence = null
    } else if (!fence) {
      const role = USER_HEAD.test(line) ? 'user' : MODEL_HEAD.test(line) ? 'model' : null
      // 各段之前是分隔线；第一段之前也可能只有标题
      if (role && (RULE.test(prev) || heads.length === 0)) heads.push({ line: i, role })
    }
    if (line.trim()) prev = line
  }
  if (!heads.length) return null

  // 标题：第一段之前的「# 标题」
  let title = ''
  for (const line of lines.slice(0, heads[0].line)) {
    const m = /^#\s+(.+?)\s*#*\s*$/.exec(line)
    if (m) {
      title = m[1].trim()
      break
    }
  }

  const turns: ImportedChat['turns'] = []
  heads.forEach((h, k) => {
    const text = trimSection(lines.slice(h.line + 1, k + 1 < heads.length ? heads[k + 1].line : lines.length))
    const last = turns[turns.length - 1]
    if (h.role === 'user') {
      // 连续的提问（中间没有回答）合并为一次提问
      if (last && !last.model) last.user = [last.user, text].filter(Boolean).join('\n\n')
      else turns.push({ user: text, model: '' })
    } else if (last) {
      // 连续的回答合并
      last.model = [last.model, text].filter(Boolean).join('\n\n')
    } else {
      turns.push({ user: '', model: text })
    }
  })
  const kept = turns.filter((t) => t.user || t.model)
  if (!kept.length) return null

  if (!title) {
    const first =
      kept
        .find((t) => t.user)
        ?.user.split('\n')
        .find((l) => l.trim()) ?? ''
    title = first.trim().slice(0, 30) || '导入的会话'
  }
  return { title, turns: kept }
}
