import type { ChatParams, ModelParams, ProviderConfig } from './types'

/** 各模型厂商的固定信息：默认配置、界面文案、支持的调用参数 */
export interface ProviderMeta {
  id: string
  name: string
  baseUrl: string
  models: { id: string; name: string }[]
  /** 支持的调用参数：只有这些参数会显示在参数面板中 */
  paramKeys: (keyof ModelParams)[]
  /** 与通用默认值不同的默认参数 */
  params?: Partial<ModelParams>
  maxStopSequences: number
  keyUrl: string
  keyPlaceholder: string
  pathHint: string
}

export const PROVIDERS: Record<string, ProviderMeta> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    models: [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite' }
    ],
    paramKeys: [
      'temperature',
      'topP',
      'topK',
      'maxOutputTokens',
      'thinkingBudget',
      'presencePenalty',
      'frequencyPenalty',
      'seed',
      'thinkingLevel',
      'includeThoughts',
      'googleSearch',
      'urlContext',
      'stopSequences'
    ],
    maxStopSequences: 5,
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: '在 Google AI Studio 获取的 API Key',
    pathHint: '/v1beta/models/…'
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    models: [
      { id: 'deepseek-flash', name: 'DeepSeek Flash' },
      { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' }
    ],
    // Presence / Frequency Penalty 已被官方弃用，Seed 与 Top K 不支持
    paramKeys: ['temperature', 'topP', 'maxOutputTokens', 'reasoningEffort', 'includeThoughts', 'stopSequences'],
    // 默认开启思考且思考内容随回复一起返回，默认显示
    params: { includeThoughts: true },
    maxStopSequences: 16,
    keyUrl: 'https://platform.deepseek.com/api_keys',
    keyPlaceholder: '在 DeepSeek 开放平台获取的 API Key',
    pathHint: '/chat/completions'
  }
}

export const providerMeta = (id: string): ProviderMeta => PROVIDERS[id] ?? PROVIDERS.gemini

export const defaultModelParams = (providerId: string): ModelParams => ({
  temperature: null,
  topP: null,
  topK: null,
  maxOutputTokens: null,
  presencePenalty: null,
  frequencyPenalty: null,
  seed: null,
  thinkingBudget: null,
  thinkingLevel: null,
  reasoningEffort: null,
  includeThoughts: false,
  googleSearch: false,
  urlContext: false,
  stopSequences: [],
  ...PROVIDERS[providerId]?.params
})

export const defaultProvider = (id: string): ProviderConfig => {
  const meta = PROVIDERS[id]
  return {
    id,
    name: meta?.name ?? id,
    apiKey: '',
    baseUrl: meta?.baseUrl ?? '',
    models: (meta?.models ?? []).map((m) => ({ ...m, enabled: true })),
    params: defaultModelParams(id)
  }
}

/** 已修改（与该厂商出厂默认值不同）的参数个数，只计算该厂商支持的参数 */
export function countCustomParams(p: ChatParams): number {
  const d = defaultModelParams(p.providerId)
  return providerMeta(p.providerId).paramKeys.filter((k) =>
    k === 'stopSequences' ? p.stopSequences.some((s) => s) : p[k] !== d[k]
  ).length
}
