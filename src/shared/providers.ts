import type { ChatParams, OAuthStatus, Protocol, ProviderConfig, ThinkingLevel } from './types'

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
    pathHint: '/responses'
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
  },
  kimi: {
    id: 'kimi',
    name: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: [
      { id: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro' },
      { id: 'kimi-k3.1-pro-highspeed', name: 'Kimi K3.1 Pro Highspeed' },
      { id: 'kimi-k3', name: 'Kimi K3' }
    ],
    keyUrl: 'https://platform.kimi.com/console/api-keys',
    keyPlaceholder: '在 Kimi 开放平台获取的 API Key',
    pathHint: '/responses'
  },
  minimax: {
    id: 'minimax',
    name: 'MiniMax',
    baseUrl: 'https://api.minimax.cn/v1',
    models: [
      { id: 'MiniMax-M4', name: 'MiniMax M4' },
      { id: 'MiniMax-M4-Highspeed', name: 'MiniMax M4 Highspeed' },
      { id: 'MiniMax-M3.1-Flash', name: 'MiniMax M3.1 Flash' }
    ],
    keyUrl: 'https://platform.minimax.cn/user-center/basic-information/interface-key',
    keyPlaceholder: '在 MiniMax 开放平台获取的 API Key',
    pathHint: '/responses'
  },
  glm: {
    id: 'glm',
    name: 'GLM',
    baseUrl: 'https://open.bigmodel.cn/api/v1',
    models: [
      { id: 'glm-5.4', name: 'GLM-5.4' },
      { id: 'glm-5.3-flash', name: 'GLM-5.3-Flash' },
      { id: 'glm-5.3-flashx', name: 'GLM-5.3-FlashX' }
    ],
    keyUrl: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    keyPlaceholder: '在智谱开放平台获取的 API Key',
    pathHint: '/responses'
  },
  qwen: {
    id: 'qwen',
    name: 'Qwen',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: [
      { id: 'qwen4-max', name: 'Qwen4-Max' },
      { id: 'qwen3.8-max', name: 'Qwen3.8-Max' },
      { id: 'qwen3.7-plus', name: 'Qwen3.7-Plus' },
      { id: 'qwen3.8-flash', name: 'Qwen3.8-Flash' }
    ],
    keyUrl: 'https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key',
    keyPlaceholder: '在阿里云百炼获取的 API Key',
    pathHint: '/responses'
  },
  grok: {
    id: 'grok',
    name: 'Grok',
    baseUrl: 'https://api.grok.com/v1',
    models: [
      { id: 'grok-4.7', name: 'Grok 4.7' },
      { id: 'grok-4.5', name: 'Grok 4.5' },
      { id: 'grok-4.3', name: 'Grok 4.3' }
    ],
    keyUrl: 'https://console.x.ai/team/default/api-keys',
    keyPlaceholder: '在 xAI Console 获取的 API Key',
    pathHint: '/responses'
  }
}

/** 用 OAuth 登录使用的厂商：没有 API Key，模型列表在登录后获取 */
export interface OAuthMeta {
  id: string
  /** 选择模型时的分类名称，与使用 API 的区分开 */
  name: string
  /** 设置 → OAuth登录配置 中的名称 */
  label: string
  /** 手动添加模型时的示例 */
  example: string
  /** 查看和管理用量的网页 */
  usageUrl: string
}

export const OAUTH_PROVIDERS: Record<string, OAuthMeta> = {
  'openai-oauth': {
    id: 'openai-oauth',
    name: 'OpenAI(OAuth)',
    label: 'OpenAI（使用 ChatGPT 登录）',
    example: 'gpt-6.2-sol',
    usageUrl: 'https://chatgpt.com/settings/usage'
  }
}

/** 达到套餐用量上限时的错误代码 */
export const USAGE_LIMIT_CODE = 'subscription_sharing_usage_limit_exceeded'

/** 自定义厂商可选的协议格式：名称、请求路径和 API 地址示例 */
export const PROTOCOLS: Record<Protocol, { name: string; path: string; example: string }> = {
  chat: { name: 'OpenAI Chat Completions', path: '/chat/completions', example: 'https://example.com/v1' },
  responses: { name: 'OpenAI Responses', path: '/responses', example: 'https://example.com/v1' },
  anthropic: { name: 'Anthropic Messages', path: '/v1/messages', example: 'https://example.com' },
  gemini: { name: 'Gemini', path: '/v1beta/models/…', example: 'https://example.com' }
}

/** 界面上厂商的排列顺序：自带的按名称的字母顺序，自定义的按创建时间排在最后 */
export function sortedProviders(providers: Record<string, ProviderConfig>): ProviderConfig[] {
  const all = Object.values(providers)
  return [
    ...all.filter((p) => !p.protocol).sort((a, b) => a.name.localeCompare(b.name, 'en')),
    ...all.filter((p) => p.protocol).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
  ]
}

/**
 * 还不能使用的原因，可以使用时为空字符串；logins 为各厂商的登录状态。
 * 自定义厂商的 API Key 可以不填（如在本机运行的模型）
 */
export function providerProblem(p: ProviderConfig, logins: Record<string, OAuthStatus>): string {
  if (OAUTH_PROVIDERS[p.id]) {
    const { state, plan } = logins[p.id] ?? { state: 'none' }
    if (state === 'none') return `尚未登录 ${p.name}。`
    if (state === 'expired') return `${p.name} 的登录已失效，请重新登录。`
    return plan ? '' : `${p.name} 没有允许使用套餐。`
  }
  if (p.protocol) return p.baseUrl.trim() ? '' : `尚未配置 ${p.name} 的 API 地址。`
  return p.apiKey.trim() ? '' : `尚未配置 ${p.name} 的 API Key。`
}

/** 已填写必需的信息或已登录，可以使用 */
export const providerReady = (p: ProviderConfig, logins: Record<string, OAuthStatus>): boolean =>
  !providerProblem(p, logins)

export const defaultProvider = (id: string): ProviderConfig => {
  const meta = PROVIDERS[id]
  return {
    id,
    name: (meta ?? OAUTH_PROVIDERS[id])?.name ?? id,
    apiKey: '',
    baseUrl: meta?.baseUrl ?? '',
    models: (meta?.models ?? []).map((m) => ({ ...m, enabled: true }))
  }
}

/** ChatParams 中类型为 T 的各项 */
type KeysOf<T> = {
  [K in keyof ChatParams]: [ChatParams[K], T] extends [T, ChatParams[K]] ? K : never
}[keyof ChatParams]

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

/** https://platform.kimi.com/docs/api/responses（2026-12-26） */
function kimiThinking(model: string): ThinkingSpec | null {
  if (/^kimi-k3(\.1-pro(-highspeed)?)?$/.test(model)) return spec('max', 'low', 'high', 'max')
  if (model === 'kimi-k3.2-flash') return spec('max', ...upToMax)
  return /^kimi-k([3-9]|\d{2})/.test(model) ? spec(null, 'low', 'high', 'max') : null
}

/** https://platform.minimaxi.com/docs/guides/text-models-matrix（2026-12-26）；M3 不能调节 */
function minimaxThinking(model: string): ThinkingSpec | null {
  if (/^MiniMax-(M4(-Highspeed)?|M3\.1-Flash)$/.test(model)) return spec('max', ...upToMax)
  if (model === 'DeepSeek-Flash') return spec('high', 'none', ...upToMax)
  return /^MiniMax-M([4-9]|\d{2})/.test(model) ? spec(null, 'low', 'medium', 'high') : null
}

/** https://docs.bigmodel.cn/cn/guide/capabilities/thinking（2026-12-26）；5.1 及更早的不能调节 */
function glmThinking(model: string): ThinkingSpec | null {
  if (/^glm-5\.[34](-|$)/.test(model)) return spec('max', 'low', 'high', 'max')
  if (/^glm-5\.2(-|$)/.test(model)) return spec('max', 'none', 'high', 'max')
  return /^glm-(5\.[5-9]|[6-9]|\d{2})/.test(model) ? spec(null, 'low', 'high', 'max') : null
}

/** https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-responses（2026-12-26） */
function qwenThinking(model: string): ThinkingSpec | null {
  if (/^qwen4/.test(model)) return spec(model === 'qwen4-max' ? 'high' : null, 'none', 'low', 'high', 'xhigh')
  if (/^qwen3\.8/.test(model)) return spec('xhigh', 'none', 'low', 'medium', 'xhigh')
  // 3.5～3.7 默认思考，只能关闭
  if (/^qwen3\.[5-7]/.test(model)) return spec(null, 'none')
  return /^qwen([5-9]|\d{2})/.test(model) ? spec(null, 'low', 'medium', 'high') : null
}

/** https://docs.grok.com/developers/model-capabilities/text/reasoning（2026-12-26）；4.20 不能调节 */
function grokThinking(model: string): ThinkingSpec | null {
  const id = model.replace(/-latest$/, '')
  if (id === 'grok-4.7' || id === 'grok-4.6') return spec('high', 'low', 'medium', 'high', 'xhigh')
  if (id === 'grok-4.5') return spec('high', 'low', 'medium', 'high')
  if (id === 'grok-4.3') return spec('low', 'none', 'low', 'medium')
  return /^grok-(4\.[89]|[5-9]|\d{2})/.test(id) ? spec(null, 'low', 'medium', 'high') : null
}

/** https://api-docs.deepseek.com/zh-cn/guides/thinking_mode（2026-12-26）；各模型相同 */
const deepseekThinking = (): ThinkingSpec => spec('high', 'none', 'low', 'high', 'max')

const THINKING_SPECS: Record<string, (model: string) => ThinkingSpec | null> = {
  gemini: geminiThinking,
  deepseek: deepseekThinking,
  claude: claudeThinking,
  gpt: gptThinking,
  'openai-oauth': gptThinking,
  kimi: kimiThinking,
  minimax: minimaxThinking,
  glm: glmThinking,
  qwen: qwenThinking,
  grok: grokThinking
}

/** 返回 null 表示该模型不支持设置思考等级；没有资料的模型（包括自定义厂商的）给出通用等级，默认等级未知 */
export const thinkingSpec = (providerId: string, model: string): ThinkingSpec | null =>
  THINKING_SPECS[providerId] ? THINKING_SPECS[providerId](model) : spec(null, 'low', 'medium', 'high')

/** 各厂商的思考等级分别保存在哪一项设置中 */
export type ThinkingKey = KeysOf<ThinkingLevel | null>
const THINKING_KEYS: Record<string, ThinkingKey> = {
  gemini: 'thinkingLevel',
  deepseek: 'deepseekEffort',
  claude: 'claudeEffort',
  gpt: 'gptEffort',
  'openai-oauth': 'openaiEffort',
  kimi: 'kimiEffort',
  minimax: 'minimaxEffort',
  glm: 'glmEffort',
  qwen: 'qwenEffort',
  grok: 'grokEffort'
}
export const thinkingKey = (providerId: string): ThinkingKey => THINKING_KEYS[providerId] ?? 'customEffort'

/** 实际需要传给接口的思考等级：选的是默认等级或模型不支持的等级时不传 */
export function effectiveThinkingLevel(p: ChatParams): ThinkingLevel | null {
  const s = thinkingSpec(p.providerId, p.model)
  const level = p[thinkingKey(p.providerId)]
  return level && s?.levels.includes(level) && level !== s.default ? level : null
}

/** DeepSeek V4 Pro 用自己的搜索工具（web_search），没有读链接 */
export const deepseekProSearch = (model: string): boolean => /^deepseek-v4-pro/.test(model)

/** 官方文档写明支持联网搜索的 DeepSeek 模型 */
export const deepseekWebTools = (model: string): boolean => model === 'deepseek-flash' || deepseekProSearch(model)

// ---------- 「参数」面板 ----------
export interface ParamToggle {
  key: KeysOf<boolean>
  label: string
  hint: string
}

const search = (key: ParamToggle['key'], hint = 'web_search：联网搜索并给出来源'): ParamToggle => ({
  key,
  label: '联网搜索',
  hint
})

const code = (key: ParamToggle['key'], hint: string): ParamToggle => ({ key, label: '代码执行', hint })

/** 各厂商的开关 */
const PARAM_TOGGLES: Record<string, ParamToggle[]> = {
  gemini: [
    code('codeExecution', 'code_execution：编写并运行 Python 代码'),
    { key: 'googleSearch', label: 'Google 搜索', hint: 'google_search：联网搜索并给出来源' },
    { key: 'urlContext', label: 'URL 上下文', hint: 'url_context：读取提问中的网页链接' }
  ],
  deepseek: [
    search('webSearch', 'deepseek_web_search：联网搜索并给出来源'),
    { key: 'readUrl', label: '读链接', hint: 'deepseek_read_url：读取提问中的网页链接' }
  ],
  claude: [
    search('claudeSearch'),
    { key: 'claudeFetch', label: '读链接', hint: 'web_fetch：读取提问中的网页和 PDF 链接' },
    code('claudeCode', 'code_execution：编写并运行 Python 代码和 Bash 命令')
  ],
  gpt: [
    search('gptSearch', 'web_search：联网搜索、打开网页并给出来源'),
    code('gptCode', 'code_interpreter：编写并运行 Python 代码')
  ],
  // 使用 ChatGPT 套餐时不支持 code_interpreter
  'openai-oauth': [search('openaiSearch', 'web_search：联网搜索、打开网页并给出来源')],
  kimi: [search('kimiSearch')],
  minimax: [search('minimaxSearch', 'web_search：联网搜索（接口不提供来源）')],
  glm: [search('glmSearch')],
  qwen: [
    search('qwenSearch'),
    { key: 'qwenFetch', label: '读链接', hint: 'web_extractor：读取网页，同时会开启联网搜索；关闭思考时不可用' },
    code('qwenCode', 'code_interpreter：编写并运行 Python 代码；关闭思考时不可用')
  ],
  grok: [
    search('grokSearch', 'web_search：联网搜索、打开网页并给出来源'),
    { key: 'grokXSearch', label: 'X 搜索', hint: 'x_search：搜索 X（推特）上的帖子和用户' },
    code('grokCode', 'code_interpreter：编写并运行 Python 代码')
  ]
}

/** 当前模型可用的开关 */
export const paramToggles = ({ providerId, model }: ChatParams): ParamToggle[] =>
  providerId === 'deepseek' && deepseekProSearch(model) ? [search('webSearch')] : (PARAM_TOGGLES[providerId] ?? [])

/** 已开启的开关个数，只计算当前模型可用的 */
export const countCustomParams = (p: ChatParams): number => paramToggles(p).filter((t) => p[t.key]).length

/** 「恢复默认」：关闭所有厂商的开关 */
export const togglesOff = (): Partial<ChatParams> =>
  Object.fromEntries(
    Object.values(PARAM_TOGGLES)
      .flat()
      .map((t) => [t.key, false])
  )
