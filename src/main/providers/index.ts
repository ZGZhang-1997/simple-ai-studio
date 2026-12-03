import { geminiProvider } from './gemini'
import type { ChatProvider } from './types'

const providers: Record<string, ChatProvider> = {
  [geminiProvider.id]: geminiProvider
}

export function getProvider(id: string): ChatProvider {
  const p = providers[id]
  if (!p) throw new Error(`不支持的模型服务商：${id}`)
  return p
}
