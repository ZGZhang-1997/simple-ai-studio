import { effectiveThinkingLevel, thinkingSpec } from '@shared/providers'
import { responsesProvider, type ResponsesVendor } from './responses'

/** 代码的输出需要明确要求才返回 */
const codeOutputs = { include: ['code_interpreter_call.outputs'] }

const gpt: ResponsesVendor = {
  id: 'gpt',
  tools: (p) => [
    ...(p.gptSearch ? ['web_search'] : []),
    // 运行环境由接口自动创建，用最小的 1 GB 内存
    ...(p.gptCode ? [{ type: 'code_interpreter', container: { type: 'auto' } }] : [])
  ],
  extra: (p) => (p.gptCode ? codeOutputs : {}),
  askSummary: (model) => thinkingSpec('gpt', model) !== null,
  // 接口返回所有类型的模型：去掉向量、语音、图片等不能对话的
  usable: (model) =>
    !/embedding|moderation|tts|whisper|transcribe|translate|realtime|audio|voice|gpt-live|image|dall-e|sora|davinci|babbage|instruct|search-(api|preview)|computer-use/i.test(
      model
    )
}

const kimi: ResponsesVendor = {
  id: 'kimi',
  tools: (p) => (p.kimiSearch ? ['web_search'] : []),
  // 搜索到的网页需要明确要求才返回
  extra: (p) => (p.kimiSearch ? { include: ['web_search_call.action.sources'] } : {}),
  // Responses API 只支持 K3 及以后的模型
  usable: (model) => /^kimi-k([3-9]|\d{2})/.test(model)
}

const minimax: ResponsesVendor = {
  id: 'minimax',
  tools: (p) => (p.minimaxSearch ? ['web_search'] : [])
}

const glm: ResponsesVendor = {
  id: 'glm',
  tools: (p) => (p.glmSearch ? ['web_search'] : []),
  // Responses API 在 /api/v1 下，模型列表只在 /api/paas/v4 下提供；官方文档没有写明这个接口
  modelsUrl: (base) => `${base.replace(/\/api\/v1$/, '/api/paas/v4')}/models`,
  listIncomplete: true,
  usable: (model) => !/image|ocr|asr|tts|cog|vidu|embedding|rerank|realtime|voice/i.test(model)
}

const qwen: ResponsesVendor = {
  id: 'qwen',
  // 读链接和代码执行不能关闭思考；读链接还须同时开启联网搜索
  tools: (p) => {
    const thinking = effectiveThinkingLevel(p) !== 'none'
    const fetch = p.qwenFetch && thinking
    return [
      ...(p.qwenSearch || fetch ? ['web_search'] : []),
      ...(fetch ? ['web_extractor'] : []),
      ...(p.qwenCode && thinking ? ['code_interpreter'] : [])
    ]
  },
  // 3.7 及更早的模型用 enable_thinking 关闭思考
  extra: (p) => (effectiveThinkingLevel(p) === 'none' ? { enable_thinking: false } : {}),
  // 接口返回百炼平台上的所有模型：只取千问的对话模型
  usable: (model) =>
    /^(qwen|qwq|qvq)/i.test(model) &&
    !/image|embedding|rerank|asr|tts|ocr|realtime|livetranslate|s2s|voice|audio|omni|captioner|guard|deep-research|-mt-|-doc-/i.test(
      model
    )
}

const grok: ResponsesVendor = {
  id: 'grok',
  tools: (p) => [
    ...(p.grokSearch ? ['web_search'] : []),
    ...(p.grokXSearch ? ['x_search'] : []),
    ...(p.grokCode ? ['code_interpreter'] : [])
  ],
  extra: (p) => (p.grokCode ? codeOutputs : {}),
  // 只列出能对话的模型（/models 还包括图片和视频模型）
  modelsUrl: (base) => `${base}/language-models`
}

export const responsesProviders = [gpt, kimi, minimax, glm, qwen, grok].map(responsesProvider)

/** 自定义厂商：有的不提供思考摘要，请求失败时会不要求摘要再试一次 */
export const customResponsesProvider = responsesProvider({ id: 'responses', tools: () => [], askSummary: () => true })
