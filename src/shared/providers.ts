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
    name: 'Gemini',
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
  },
  claude: {
    id: 'claude',
    name: 'Claude',
    baseUrl: 'https://api.anthropic.com',
    models: [
      { id: 'claude-opus-5-6', name: 'Claude Opus 5.6' },
      { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6' },
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
      { id: 'claude-fable-5-2', name: 'Claude Fable 5.2' }
    ],
    keyUrl: 'https://platform.claude.com/settings/keys',
    keyPlaceholder: '在 Claude Console 获取的 API Key',
    pathHint: '/v1/messages'
  },
  gpt: {
    id: 'gpt',
    name: 'GPT',
    baseUrl: 'https://api.openai.com/v1',
    models: [
      { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra' },
      { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
      { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra' },
      { id: 'gpt-6-luna', name: 'GPT-6 Luna' }
    ],
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: '在 OpenAI 平台获取的 API Key',
    pathHint: '/responses'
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

// ---------- 思考等级 ----------
export interface ThinkingSpec {
  levels: ThinkingLevel[]
  /** 不传时模型使用的等级；null 表示未知 */
  default: ThinkingLevel | null
}

const spec = (def: ThinkingLevel | null, ...levels: ThinkingLevel[]): ThinkingSpec => ({ levels, default: def })

/** Gemini：接口不提供各模型支持的等级，取自 https://aistudio.google.com/docs/thinking（2026-12-03） */
const GEMINI_THINKING: Record<string, ThinkingSpec> = {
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

/** 已停用的 Gemini 模型，官方自动转到后者 */
const GEMINI_ROUTED: Record<string, string> = {
  'gemini-3.7-flash': 'gemini-3.8-flash',
  'gemini-3.5-flash': 'gemini-3.6-flash',
  'gemini-2.5-pro': 'gemini-3.8-flash',
  'gemini-2.5-flash': 'gemini-3.5-flash-lite'
}

function geminiThinking(model: string): ThinkingSpec | null {
  const id = GEMINI_ROUTED[model] ?? model
  if (GEMINI_THINKING[id]) return GEMINI_THINKING[id]
  if (/^gemini-[12]\./.test(id)) return null
  return spec(null, 'low', 'medium', 'high')
}

/** Claude 模型的版本：主版本 × 100 + 次版本（claude-opus-5-6 为 506）；认不出时为 0 */
export function claudeVersion(model: string): number {
  const m = model.match(/claude-(?:[a-z]+-)+(\d{1,2})(?:[-.](\d{1,2}))?(?!\d)/)
  return m ? Number(m[1]) * 100 + Number(m[2] ?? 0) : 0
}

const CLAUDE_LEVELS: ThinkingLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']
/** 不传时模型使用的等级，取自 https://platform.claude.com/docs/en/build-with-claude/effort（2026-12-26） */
const CLAUDE_DEFAULTS: Record<string, ThinkingLevel> = {
  'claude-fable-5-2': 'high',
  'claude-fable-5-1': 'high',
  'claude-fable-5': 'high',
  'claude-opus-5-6': 'medium',
  'claude-opus-5-5': 'medium',
  'claude-opus-5': 'high',
  'claude-opus-4-8': 'high',
  'claude-opus-4-7': 'high',
  'claude-sonnet-5-6': 'medium',
  'claude-sonnet-5-5': 'high',
  'claude-sonnet-5': 'high',
  'claude-haiku-5-5': 'medium'
}

function claudeThinking(model: string): ThinkingSpec | null {
  const version = claudeVersion(model)
  if (version >= 407) return spec(CLAUDE_DEFAULTS[model] ?? null, ...CLAUDE_LEVELS)
  if (version === 406) return spec('high', 'low', 'medium', 'high', 'max')
  if (/claude-opus-4-5/.test(model)) return spec('high', 'low', 'medium', 'high')
  return null
}

const upToMax: ThinkingLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']
/** 取自 https://developers.openai.com/api/docs/models 中各模型的说明（2026-12-26）；默认为 null 的官方没有说明 */
const GPT_THINKING: Record<string, ThinkingSpec> = {
  'gpt-6.3-astra': spec('medium', ...upToMax),
  'gpt-6.2-astra': spec(null, ...upToMax),
  'gpt-6-astra': spec(null, ...upToMax),
  'gpt-6.2-sol': spec(null, ...upToMax),
  'gpt-6.1-sol': spec('medium', ...upToMax),
  'gpt-6-sol': spec('medium', 'none', ...upToMax),
  'gpt-6.1-terra': spec('medium', 'none', ...upToMax),
  'gpt-6-luna': spec('medium', 'none', ...upToMax),
  'gpt-5.6-sol': spec('medium', 'none', ...upToMax),
  'gpt-5.6-terra': spec('medium', 'none', ...upToMax),
  'gpt-5.6-luna': spec('medium', 'none', ...upToMax),
  'gpt-5.5': spec('medium', 'none', 'low', 'medium', 'high', 'xhigh'),
  'gpt-5.4': spec('none', 'none', 'low', 'medium', 'high', 'xhigh'),
  'gpt-5.4-mini': spec('none', 'none', 'low', 'medium', 'high', 'xhigh'),
  'gpt-5.2': spec('none', 'none', 'low', 'medium', 'high', 'xhigh')
}

function gptThinking(model: string): ThinkingSpec | null {
  // 带日期的快照（gpt-5.4-2026-03-05）与不带日期的相同
  const id = model.replace(/-\d{4}-\d{2}-\d{2}$/, '')
  if (GPT_THINKING[id]) return GPT_THINKING[id]
  // GPT-4 系列和 chat-latest 不是思考模型
  return /^(gpt-([5-9]|\d{2})|o\d)/.test(id) ? spec(null, 'low', 'medium', 'high') : null
}

const THINKING_SPECS: Record<string, (model: string) => ThinkingSpec | null> = {
  gemini: geminiThinking,
  claude: claudeThinking,
  gpt: gptThinking
}

/** 返回 null 表示该模型不支持设置思考等级；没有资料的模型给出通用等级，默认等级未知 */
export const thinkingSpec = (providerId: string, model: string): ThinkingSpec | null =>
  THINKING_SPECS[providerId]?.(model) ?? null

/** 各厂商的思考等级分别保存在哪一项设置中 */
export type ThinkingKey = 'thinkingLevel' | 'claudeEffort' | 'gptEffort'
const THINKING_KEYS: Record<string, ThinkingKey> = { claude: 'claudeEffort', gpt: 'gptEffort' }
export const thinkingKey = (providerId: string): ThinkingKey => THINKING_KEYS[providerId] ?? 'thinkingLevel'

/** 实际需要传给接口的思考等级：选的是默认等级或模型不支持的等级时不传 */
export function effectiveThinkingLevel(p: ChatParams): ThinkingLevel | null {
  const s = thinkingSpec(p.providerId, p.model)
  const level = p[thinkingKey(p.providerId)]
  return level && s?.levels.includes(level) && level !== s.default ? level : null
}

/** 官方文档只说明 deepseek-flash 支持联网搜索和读链接 */
export const deepseekWebTools = (model: string): boolean => model === 'deepseek-flash'

/** 「参数」面板中已开启的设置个数，只计算当前厂商的设置 */
export function countCustomParams(p: ChatParams): number {
  const on: Record<string, boolean[]> = {
    gemini: [p.codeExecution, p.googleSearch, p.urlContext],
    deepseek: [p.webSearch, p.readUrl],
    claude: [p.claudeSearch, p.claudeFetch],
    gpt: [p.gptSearch]
  }
  return (on[p.providerId] ?? []).filter(Boolean).length
}
