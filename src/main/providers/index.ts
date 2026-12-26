import { claudeProvider } from './claude'
import { deepseekProvider } from './deepseek'
import { geminiProvider } from './gemini'
import { responsesProviders } from './responsesVendors'
import type { ChatProvider } from './types'

const providers: Record<string, ChatProvider> = Object.fromEntries(
  [geminiProvider, deepseekProvider, claudeProvider, ...responsesProviders].map((p) => [p.id, p])
)

export function getProvider(id: string): ChatProvider {
  const p = providers[id]
  if (!p) throw new Error(`不支持的模型厂商：${id}`)
  return p
}
