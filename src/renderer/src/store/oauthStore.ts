import { create } from 'zustand'
import { OAUTH_PROVIDERS } from '@shared/providers'
import type { OAuthLoginMode, OAuthStatus } from '@shared/types'
import { errText, refreshModels } from './appStore'
import { alertDialog, showToast } from './uiStore'

interface OAuthState {
  /** 用 OAuth 登录的各厂商的登录状态 */
  logins: Record<string, OAuthStatus>
  /** 正在等待浏览器中的登录，或正在退出（关闭设置后仍继续） */
  busy: Record<string, 'login' | 'logout' | undefined>
  /** 上次登录失败的原因 */
  errors: Record<string, string>
  /** 登录后获取到模型列表的次数：增加时展开选择模型的菜单 */
  fetched: Record<string, number>
}

export const useOAuth = create<OAuthState>(() => ({ logins: {}, busy: {}, errors: {}, fetched: {} }))

const patch = <K extends keyof OAuthState>(key: K, id: string, value: OAuthState[K][string]): void =>
  useOAuth.setState((s) => ({ [key]: { ...s[key], [id]: value } }) as Partial<OAuthState>)

export function initOAuth(logins: Record<string, OAuthStatus>): void {
  useOAuth.setState({ logins })
  window.api.onOAuthStatus((id, status) => patch('logins', id, status))
}

/** 在浏览器中登录；完成后更新模型列表 */
export async function login(id: string, mode: OAuthLoginMode): Promise<void> {
  patch('busy', id, 'login')
  patch('errors', id, '')
  let first = false
  try {
    const result = await window.api.oauthLogin(id, mode)
    if (!result) return
    patch('logins', id, result.status)
    if (!result.status.plan) return
    first = result.first
  } catch (e) {
    patch('errors', id, `登录失败：${errText(e)}`)
    return
  } finally {
    patch('busy', id, undefined)
  }
  if (first) {
    await alertDialog(
      '正在使用 ChatGPT 套餐',
      `在本软件中选用「${OAUTH_PROVIDERS[id].name}」的模型时，使用 ChatGPT 套餐的用量，可以在 ChatGPT 的设置中查看和管理。`,
      '知道了'
    )
  }
  try {
    const n = await refreshModels(id)
    showToast(`已获取 ${n} 个模型，请勾选需要使用的模型`)
    patch('fetched', id, (useOAuth.getState().fetched[id] ?? 0) + 1)
  } catch (e) {
    showToast(`获取模型列表失败：${errText(e)}`)
  }
}

export const cancelLogin = (id: string): Promise<void> => window.api.oauthCancel(id)

export async function logout(id: string): Promise<void> {
  patch('busy', id, 'logout')
  patch('errors', id, '')
  try {
    const revoked = await window.api.oauthLogout(id)
    const { account } = useOAuth.getState().logins[id] ?? {}
    patch('logins', id, { state: 'none', account })
    if (!revoked) {
      await alertDialog(
        '已退出登录',
        '本机上的登录信息已清除，但没能通知 OpenAI 撤销授权。可以在 ChatGPT 的「设置 → 安全和登录」中断开本软件。'
      )
    }
  } catch (e) {
    patch('errors', id, `退出失败：${errText(e)}`)
  } finally {
    patch('busy', id, undefined)
  }
}
