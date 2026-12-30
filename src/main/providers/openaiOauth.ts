import { net } from 'electron'
import { thinkingSpec } from '@shared/providers'
import type { ProviderConfig } from '@shared/types'
import { accessToken, OPENAI_API } from '../oauth/openai'
import { bearer, readJson, RequestError } from './http'
import { responsesProvider } from './responses'
import type { ChatProvider } from './types'

/**
 * 用 ChatGPT 账号登录后以套餐的用量调用 Responses API，请求格式与 GPT 相同，但不支持代码执行等工具：
 * https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations（2026-12-30）
 */
const ID = 'openai-oauth'

const EXPLAIN: Record<string, string> = {
  subscription_sharing_usage_limit_exceeded:
    '已达到用量上限：可能是 ChatGPT 套餐的上限，也可能是在 ChatGPT 中为本软件设置的上限',
  subscription_sharing_user_not_eligible: '当前的 ChatGPT 账号或工作区不能在其他应用中使用套餐',
  subscription_sharing_usage_unavailable: '暂时无法查询 ChatGPT 套餐的用量，请稍后再试',
  subscription_sharing_user_unavailable: '暂时无法获取 ChatGPT 账号的信息，请稍后再试',
  subscription_sharing_unsupported_capability: '使用 ChatGPT 套餐时不支持这个模型或请求中的某项内容',
  subscription_sharing_route_not_supported: '使用 ChatGPT 套餐时不支持这个接口',
  subscription_sharing_invalid_user: 'OpenAI 无法确认 ChatGPT 账号，请稍后再试；仍然如此时请退出后重新登录',
  chatpass_v2_scope_not_authorized: '没有使用 ChatGPT 套餐的权限',
  chatpass_v2_invalid_authorization_context: '没有使用 ChatGPT 套餐的权限'
}

/** 还没有交给接口处理就被拒绝的，只有 HTTP 状态 */
const EXPLAIN_STATUS: Record<number, string> = {
  401: 'OpenAI 没有接受 ChatGPT 登录',
  403: '不允许使用 ChatGPT 套餐，可能是账号的权限或所在地区的限制',
  503: '暂时不能使用 ChatGPT 套餐，请稍后再试'
}

function explain({ message, code, status, requestId }: RequestError): string | undefined {
  const text = EXPLAIN[code ?? ''] ?? (code ? undefined : EXPLAIN_STATUS[status ?? 0])
  return text && `${text}。（${[message, requestId && `请求编号 ${requestId}`].filter(Boolean).join('；')}）`
}

const base = responsesProvider({
  id: ID,
  tools: (p) => (p.openaiSearch ? ['web_search'] : []),
  askSummary: (model) => thinkingSpec(ID, model) !== null,
  explainError: explain
})

/** 带上访问令牌执行；令牌在到期前就被拒绝时换新后再试一次（此时还没有开始回答） */
async function authorized<T>(config: ProviderConfig, run: (config: ProviderConfig) => Promise<T>): Promise<T> {
  // 地址固定，不使用设置中的：令牌只能发给 OpenAI
  const using = (token: string): ProviderConfig => ({ ...config, baseUrl: OPENAI_API, apiKey: token })
  const token = await accessToken()
  try {
    return await run(using(token))
  } catch (e) {
    if (!(e instanceof RequestError) || e.status !== 401) throw e
    return run(using(await accessToken(token)))
  }
}

export const openaiOauthProvider: ChatProvider = {
  id: ID,

  // 账号可用的模型，格式与 API 的模型列表不同
  listModels: (config) =>
    authorized(config, async (c) => {
      const res = await net.fetch(`${c.baseUrl}/models`, { headers: bearer(c), credentials: 'omit' })
      const j = await readJson<{ models?: { slug?: string; display_name?: string; visibility?: string }[] }>(res)
      return (j.models ?? []).flatMap((m) =>
        m.slug && m.visibility === 'list' ? [{ id: m.slug, name: m.display_name || m.slug }] : []
      )
    }),

  streamChat: (req, emit, signal) =>
    authorized(req.provider, (provider) => base.streamChat({ ...req, provider }, emit, signal)),

  // 登录即可确认能否使用，界面上没有测试连接
  test: () => Promise.reject(new Error('不支持测试连接'))
}
