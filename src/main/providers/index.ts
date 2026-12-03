import { deepseekProvider } from './deepseek'
import { geminiProvider } from './gemini'
import type { ChatProvider } from './types'

const providers: Record<string, ChatProvider> = {
  [geminiProvider.id]: geminiProvider,
  [deepseekProvider.id]: deepseekProvider
}

export function getProvider(id: string): ChatProvider {
  const p = providers[id]
  if (!p) throw new Error(`不支持的模型厂商：${id}`)
  return p
}
