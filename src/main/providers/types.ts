import type { ChatEvent, ChatRequest, ProviderConfig, RemoteModel } from '@shared/types'

export type EmitFn = (e: ChatEvent) => void

/** 一个模型服务商的实现。新增服务商（如 OpenAI）时实现该接口并在 index.ts 注册即可。 */
export interface ChatProvider {
  id: string
  listModels(config: ProviderConfig): Promise<RemoteModel[]>
  /** 流式对话：通过 emit 逐段推送内容；结束时推送 done 或 error */
  streamChat(req: ChatRequest, emit: EmitFn, signal: AbortSignal): Promise<void>
  /** 测试连接，返回模型的简短回复 */
  test(config: ProviderConfig, model: string): Promise<string>
}
