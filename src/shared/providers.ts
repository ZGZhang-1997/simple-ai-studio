import type { ChatParams, ProviderConfig, ThinkingLevel } from './types'

/** 各模型厂商的固定信息：默认配置和界面文案 */
export interface ProviderMeta {
  id: string
  name: string
  baseUrl: string
  models: { id: string; name: string }[]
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
      { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' },
      { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite' },
      { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon' },
      { id: 'gemini-4-neon', name: 'Gemini 4 Neon' },
      { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' }
    ],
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
    keyUrl: 'https://platform.deepseek.com/api_keys',
    keyPlaceholder: '在 DeepSeek 开放平台获取的 API Key',
    pathHint: '/chat/completions'
  }
}

export const providerMeta = (id: string): ProviderMeta => PROVIDERS[id] ?? PROVIDERS.gemini

export const defaultProvider = (id: string): ProviderConfig => {
  const meta = PROVIDERS[id]
  return {
    id,
    name: meta?.name ?? id,
    apiKey: '',
    baseUrl: meta?.baseUrl ?? '',
    models: (meta?.models ?? []).map((m) => ({ ...m, enabled: true }))
  }
}

// ---------- Gemini 思考等级 ----------
export interface ThinkingSpec {
  levels: ThinkingLevel[]
  /** 不传时模型使用的等级；null 表示未知 */
  default: ThinkingLevel | null
}

const spec = (def: ThinkingLevel, ...levels: ThinkingLevel[]): ThinkingSpec => ({ levels, default: def })

/** 接口不提供各模型支持的等级，取自 https://aistudio.google.com/docs/thinking（2026-12-03） */
const THINKING: Record<string, ThinkingSpec> = {
  'gemini-4-carbon': spec('medium', 'low', 'medium', 'high'),
  'gemini-4-argon': spec('medium', 'low', 'medium', 'high'),
  'gemini-4-neon': spec('high', 'low', 'medium', 'high', 'xhigh'),
  'gemini-4-hydrogen': spec('high', 'low', 'medium', 'high', 'xhigh'),
  'gemini-3.8-flash': spec('medium', 'low', 'medium', 'high'),
  'gemini-3.6-flash': spec('medium', 'minimal', 'low', 'medium', 'high'),
  'gemini-3.5-flash-lite': spec('minimal', 'minimal', 'low', 'medium', 'high'),
  'gemini-3.1-pro-preview': spec('high', 'low', 'medium', 'high'),
  'gemini-3.1-flash-lite': spec('minimal', 'minimal', 'low', 'medium', 'high'),
  'gemini-3.1-flash-lite-image': spec('minimal', 'minimal', 'high'),
  'gemini-3-flash-preview': spec('high', 'minimal', 'low', 'medium', 'high'),
  'gemini-robotics-er-2-preview': spec('high', 'minimal', 'low', 'medium', 'high')
}

/** 已停用的模型，官方自动转到后者 */
const ROUTED: Record<string, string> = {
  'gemini-3.7-flash': 'gemini-3.8-flash',
  'gemini-3.5-flash': 'gemini-3.6-flash',
  'gemini-2.5-pro': 'gemini-3.8-flash',
  'gemini-2.5-flash': 'gemini-3.5-flash-lite'
}

/** 返回 null 表示该模型不支持设置思考等级；表中没有的模型给出通用等级，默认等级未知 */
export function thinkingSpec(model: string): ThinkingSpec | null {
  const id = ROUTED[model] ?? model
  if (THINKING[id]) return THINKING[id]
  if (/^gemini-[12]\./.test(id)) return null
  return { levels: ['low', 'medium', 'high'], default: null }
}

/** 实际需要传给接口的思考等级：选的是默认等级或模型不支持的等级时不传 */
export function effectiveThinkingLevel(p: ChatParams): ThinkingLevel | null {
  const s = thinkingSpec(p.model)
  return p.thinkingLevel && s?.levels.includes(p.thinkingLevel) && p.thinkingLevel !== s.default ? p.thinkingLevel : null
}

/** 官方文档只说明 deepseek-flash 支持联网搜索和读链接 */
export const deepseekWebTools = (model: string): boolean => model === 'deepseek-flash'

/** 与默认不同的设置个数，只计算当前厂商的设置 */
export function countCustomParams(p: ChatParams): number {
  const on =
    p.providerId === 'deepseek'
      ? [p.webSearch, p.readUrl]
      : [p.codeExecution, p.googleSearch, p.urlContext, effectiveThinkingLevel(p)]
  return on.filter(Boolean).length
}
