import type { OAuthLoginMode, OAuthLoginResult, OAuthStatus } from '@shared/types'
import * as openai from './openai'

/** 通过 OAuth 登录使用的厂商，见 shared/providers.ts 中的 OAUTH_PROVIDERS */
interface OAuthClient {
  status(): Promise<OAuthStatus>
  login(mode: OAuthLoginMode): Promise<OAuthLoginResult | null>
  cancel(): void
  logout(): Promise<boolean>
}

const clients: Record<string, OAuthClient> = { 'openai-oauth': openai }

export function oauthClient(id: string): OAuthClient {
  const client = clients[id]
  if (!client) throw new Error(`不支持的登录方式：${id}`)
  return client
}

export async function oauthStatuses(): Promise<Record<string, OAuthStatus>> {
  return Object.fromEntries(await Promise.all(Object.entries(clients).map(async ([id, c]) => [id, await c.status()])))
}
