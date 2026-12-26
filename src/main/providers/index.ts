import { claudeProvider } from './claude'
import { deepseekProvider } from './deepseek'
import { geminiProvider } from './gemini'
import { gptProvider } from './gpt'
import type { ChatProvider } from './types'

const providers: Record<string, ChatProvider> = {
  [geminiProvider.id]: geminiProvider,
  [deepseekProvider.id]: deepseekProvider,
  [claudeProvider.id]: claudeProvider,
  [gptProvider.id]: gptProvider
}

export function getProvider(id: string): ChatProvider {
  const p = providers[id]
  if (!p) throw new Error(`不支持的模型厂商：${id}`)
  return p
}
