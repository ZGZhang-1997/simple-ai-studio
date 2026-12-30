import { togglesOff } from '@shared/providers'
import type { ChatRequest, Protocol, ProviderConfig } from '@shared/types'
import { chatProvider } from './chat'
import { claudeProvider } from './claude'
import { deepseekProvider } from './deepseek'
import { geminiProvider } from './gemini'
import { openaiOauthProvider } from './openaiOauth'
import { customResponsesProvider, responsesProviders } from './responsesVendors'
import type { ChatProvider, EmitFn } from './types'

const providers: Record<string, ChatProvider> = Object.fromEntries(
  [geminiProvider, deepseekProvider, claudeProvider, openaiOauthProvider, ...responsesProviders].map((p) => [p.id, p])
)

/** 自定义厂商按协议格式选用实现 */
const protocols: Record<Protocol, ChatProvider> = {
  chat: chatProvider,
  responses: customResponsesProvider,
  anthropic: claudeProvider,
  gemini: geminiProvider
}

export function getProvider(config: ProviderConfig): ChatProvider {
  const p = config.protocol ? protocols[config.protocol] : providers[config.id]
  if (!p) throw new Error(`不支持的模型厂商：${config.name}`)
  return p
}

export function streamChat(req: ChatRequest, emit: EmitFn, signal: AbortSignal): Promise<void> {
  const { provider } = req
  // 自定义厂商没有联网搜索等开关：不使用同一会话中为其他厂商打开的
  const params = provider.protocol ? { ...req.params, ...togglesOff() } : req.params
  return getProvider(provider).streamChat({ ...req, params }, emit, signal)
}
