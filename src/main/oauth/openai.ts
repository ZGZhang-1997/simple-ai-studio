import { net, safeStorage, shell } from 'electron'
import {
  createHash,
  createPublicKey,
  randomBytes,
  randomUUID,
  timingSafeEqual,
  verify,
  type webcrypto
} from 'node:crypto'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { OAuthLoginMode, OAuthLoginResult, OAuthStatus } from '@shared/types'
import { getMainWindow } from '../auxWindow'
import { getDataDir, readJson, writeJsonAtomic } from '../storage'

/**
 * Sign in with ChatGPT：用 ChatGPT 账号登录，以套餐的用量调用 Responses API。
 * 按官方文档中本机运行的开源程序的做法：https://developers.openai.com/siwc/token-sharing-open-source（2026-12-30）
 *
 *  - 在系统浏览器中登录和授权（OAuth 授权码 + PKCE），结果回到本机 127.0.0.1 上临时打开的端口；
 *  - 第一次登录时登记本程序，得到该账号专用的 client_id，之后登录同一账号沿用它，没有客户端密钥；
 *  - 令牌只在主进程中使用，由系统加密后保存在 data/oauth.json，不发给页面，也不写入备份。
 */

/** 仅用于测试：把登录和接口的地址都指向本机的模拟服务器 */
const testUrl = ((): string | null => {
  const u = process.env['SAS_OAUTH_URL']
  return u && /^http:\/\/127\.0\.0\.1:\d+$/.test(u) ? u : null
})()
const ISSUER = testUrl ?? 'https://auth.openai.com'
const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`
const REVOKE_URL = `${ISSUER}/api/accounts/oauth/revoke`
const JWKS_URL = `${ISSUER}/.well-known/jwks.json`
/** 令牌只能发给这个地址（不使用设置中的 API 地址） */
export const OPENAI_API = `${testUrl ?? 'https://api.openai.com'}/v1`

const RESOURCE = 'https://api.openai.com/v1'
const PLAN_SCOPE = 'chatgpt.tokens.use.direct'
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`
/** 第一次登录（登记本程序）时用的 client_id */
const NEW_CLIENT = 'dynamic_agent_client'
const APP_NAME = 'Simple AI Studio'
const CALLBACK_PATH = '/auth/callback'
/** 优先使用的端口，被占用时由系统分配（只有端口可以变） */
const CALLBACK_PORT = 1455

const LOGIN_TIMEOUT = 10 * 60_000
const REQUEST_TIMEOUT = 30_000
/** 访问令牌（有效期 1 小时）剩余不到这么久时换新 */
const REFRESH_BEFORE = 5 * 60_000
/** 核对登录凭证的有效期时允许的本机时钟误差 */
const CLOCK_SKEW = 5 * 60_000

const WHERE = '设置 → OAuth登录配置'

// ---------- 保存 ----------
interface Tokens {
  access: string
  /** 每次换新后都会更换 */
  refresh?: string
  expiresAt: number
  scopes: string[]
}

interface Store {
  /** 本机的标识，第一次登录前生成，之后不变 */
  hostId: string
  /** 登记过的账号：退出登录后保留，再次登录时沿用 */
  registration?: { clientId: string; subject: string; email?: string; name?: string }
  tokens?: Tokens
  /** 登录已失效（在 ChatGPT 中断开，或超过 30 天没有使用） */
  expired?: boolean
  /** 已显示过第一次登录的说明 */
  welcomed?: boolean
}

const storePath = (): string => join(getDataDir(), 'oauth.json')

let loaded: Promise<Store> | null = null
/** 内容整个加密；无法解密（换了电脑或用户）时按没有登录过处理 */
const load = (): Promise<Store> =>
  (loaded ??= (async () => {
    const saved = await readJson<{ openai?: string }>(storePath())
    try {
      if (saved?.openai) {
        const { result } = await safeStorage.decryptStringAsync(Buffer.from(saved.openai, 'base64'))
        return JSON.parse(result) as Store
      }
    } catch {
      // 见上
    }
    return { hostId: `urn:uuid:${randomUUID()}` }
  })())

async function save(store: Store): Promise<void> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('系统加密不可用，无法保存登录信息')
  const enc = (await safeStorage.encryptStringAsync(JSON.stringify(store))).toString('base64')
  await writeJsonAtomic(storePath(), { openai: enc }, 0o600)
}

const hasPlan = (t: Tokens | undefined): boolean => !!t?.scopes.includes(PLAN_SCOPE)

function toStatus({ registration, tokens, expired }: Store): OAuthStatus {
  const account = registration?.email || registration?.name
  if (tokens) return { state: 'ok', account, plan: hasPlan(tokens) }
  return { state: expired ? 'expired' : 'none', account }
}

export const status = async (): Promise<OAuthStatus> => toStatus(await load())

/** 告诉页面登录状态已改变（如使用中发现登录已失效） */
function notify(store: Store): void {
  getMainWindow()?.webContents.send('oauth:status', 'openai-oauth', toStatus(store))
}

// ---------- 请求 ----------
class OAuthError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number
  ) {
    super(message)
  }
}

/** 表单格式的 POST 请求；失败时抛出 OAuthError */
async function post(url: string, form: Record<string, string>, signal?: AbortSignal): Promise<string> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT)
  const res = await net.fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
    credentials: 'omit',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  })
  const body = await res.text()
  if (res.ok) return body
  // {"error":"代码","error_description":"说明"} 或 {"error":{"code":"代码","message":"说明"}}
  let code = ''
  let message = ''
  try {
    const { error, error_description } = JSON.parse(body)
    code = String((typeof error === 'string' ? error : error?.code) ?? '')
    message = String(error_description ?? error?.message ?? '')
  } catch {
    // 不是 JSON
  }
  throw new OAuthError(
    `HTTP ${res.status}${[code, message]
      .filter(Boolean)
      .map((s) => `：${s}`)
      .join('')}`,
    code,
    res.status
  )
}

interface TokenResponse {
  access_token?: string
  refresh_token?: string
  id_token?: string
  expires_in?: number
  scope?: string
}

/** previous：换新之前的令牌，返回中没有的项沿用 */
function toTokens(r: TokenResponse, previous?: Tokens): Tokens {
  if (!r.access_token) throw new Error('OpenAI 没有返回访问令牌')
  return {
    access: r.access_token,
    refresh: r.refresh_token ?? previous?.refresh,
    expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000,
    // 按 OAuth 的规定，没有返回时与请求的相同
    scopes: r.scope !== undefined ? r.scope.split(/\s+/).filter(Boolean) : (previous?.scopes ?? SCOPES.split(' '))
  }
}

interface Claims {
  iss?: string
  aud?: string | string[]
  azp?: string
  exp?: number
  nonce?: string
  sub?: string
  email?: string
  name?: string
}

/** 核对登录凭证：签名、签发者、接收者、有效期和本次登录的随机值 */
async function verifyIdToken(token: string, clientId: string, nonce: string, signal: AbortSignal): Promise<Claims> {
  const invalid = (why: string): Error => new Error(`登录凭证无效（${why}）`)
  const [head, payload, signature] = token.split('.')
  if (!head || !payload || !signature) throw invalid('格式')
  const decode = (s: string): unknown => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'))
  const { alg, kid } = decode(head) as { alg?: string; kid?: string }
  if (alg !== 'RS256') throw invalid('签名算法')
  const res = await net.fetch(JWKS_URL, {
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT)])
  })
  if (!res.ok) throw new Error(`无法获取 OpenAI 的公钥：HTTP ${res.status}`)
  const { keys = [] } = (await res.json()) as { keys?: (webcrypto.JsonWebKey & { kid?: string })[] }
  const key = keys.find((k) => k.kid === kid && k.kty === 'RSA')
  if (!key) throw invalid('找不到对应的公钥')
  const publicKey = createPublicKey({ key, format: 'jwk' })
  if (!verify('RSA-SHA256', Buffer.from(`${head}.${payload}`), publicKey, Buffer.from(signature, 'base64url')))
    throw invalid('签名')
  const claims = decode(payload) as Claims
  const audience = [claims.aud].flat()
  if (claims.iss !== ISSUER) throw invalid('签发者')
  if (!audience.includes(clientId) || (audience.length > 1 && claims.azp !== clientId)) throw invalid('接收者')
  if (!claims.exp || claims.exp * 1000 < Date.now() - CLOCK_SKEW) throw invalid('已过期，请检查本机的时间')
  if (claims.nonce !== nonce) throw invalid('不是本次登录的')
  if (!claims.sub) throw invalid('没有账号')
  return claims
}

// ---------- 浏览器登录后的回调 ----------
const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function sendPage(res: ServerResponse, code: number, title: string, text: string): void {
  res.writeHead(code, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    Connection: 'close'
  })
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${escapeHtml(title)} - ${APP_NAME}</title>
<style>:root{color-scheme:light dark}body{font:15px/1.7 system-ui,sans-serif;display:grid;place-content:center;height:90vh;margin:0;text-align:center}h1{font-size:20px;margin:0 0 6px}p{margin:0;opacity:.75;max-width:560px}</style>
<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p></html>`)
}

/** 只在本机（127.0.0.1）打开的临时端口 */
async function listen(): Promise<{ server: Server; redirectUri: string }> {
  const open = (port: number): Promise<Server> =>
    new Promise((resolve, reject) => {
      const server = createServer()
      server.once('error', reject)
      server.listen(port, '127.0.0.1', () => resolve(server))
    })
  const server = await open(CALLBACK_PORT).catch(() => open(0))
  return { server, redirectUri: `http://127.0.0.1:${(server.address() as AddressInfo).port}${CALLBACK_PATH}` }
}

const same = (a: string, b: string): boolean => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

/** 等待浏览器带着本次登录的 state 回来；其他请求一律拒绝，不影响等待 */
function waitForCallback(
  server: Server,
  redirectUri: string,
  state: string,
  signal: AbortSignal
): Promise<{ query: URLSearchParams; res: ServerResponse }> {
  return new Promise((resolve, reject) => {
    let done = false
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    server.on('request', (req, res) => {
      const url = URL.canParse(req.url ?? '', redirectUri) ? new URL(req.url!, redirectUri) : null
      if (req.method !== 'GET' || req.headers.host !== new URL(redirectUri).host || url?.pathname !== CALLBACK_PATH) {
        res.writeHead(404, { Connection: 'close' }).end()
        return
      }
      if (done || !same(url.searchParams.get('state') ?? '', state)) {
        sendPage(res, 400, '登录请求无效', '这个登录请求不是由本软件发起的，或已经处理过。请回到软件中重新登录。')
        return
      }
      done = true
      resolve({ query: url.searchParams, res })
    })
  })
}

// ---------- 登录和退出 ----------
class Cancelled extends Error {}

let attempt: AbortController | null = null

export const cancel = (): void => attempt?.abort(new Cancelled())

/**
 * 登录：在系统浏览器中打开 OpenAI 的登录页，完成后保存令牌。
 * mode 为 other 时登录另一个账号（重新登记），为 consent 时重新询问是否允许使用套餐。用户取消时返回 null
 */
export async function login(mode: OAuthLoginMode): Promise<OAuthLoginResult | null> {
  cancel()
  const controller = new AbortController()
  attempt = controller
  const { signal } = controller
  const timer = setTimeout(() => controller.abort(new Error('等待登录超时，请重新登录')), LOGIN_TIMEOUT)
  let server: Server | undefined
  let page: ServerResponse | undefined
  try {
    const store = await load()
    // 登录前就保存本机的标识；不能加密保存时不再继续
    await save(store)
    const known = mode === 'other' ? undefined : store.registration
    const state = randomBytes(32).toString('base64url')
    const nonce = randomBytes(32).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')

    const local = await listen()
    server = local.server
    signal.throwIfAborted()
    const callback = waitForCallback(server, local.redirectUri, state, signal)
    const query = new URLSearchParams({
      client_id: known?.clientId ?? NEW_CLIENT,
      ...(known ? {} : { agent_name_hint: APP_NAME }),
      ext_agent_host_id: store.hostId,
      response_type: 'code',
      redirect_uri: local.redirectUri,
      scope: SCOPES,
      resource: RESOURCE,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      ...(known?.email ? { login_hint: known.email } : {}),
      ...(mode === 'consent' ? { prompt: 'consent' } : {})
    })
    await Promise.race([shell.openExternal(`${AUTHORIZE_URL}?${query}`), callback])

    const result = await callback
    page = result.res
    const error = result.query.get('error')
    if (error === 'access_denied') throw new Error('没有同意授权')
    if (error) throw new Error([error, result.query.get('error_description')].filter(Boolean).join('：'))
    const issuer = result.query.get('iss')
    if (issuer && issuer !== ISSUER) throw new Error('登录结果不是由 OpenAI 返回的')
    const code = result.query.get('code')
    const issued = result.query.get('client_id')
    const clientId = known?.clientId ?? issued
    if (!code || !clientId || clientId === NEW_CLIENT) throw new Error('OpenAI 返回的登录结果不完整')
    if (known && issued && issued !== known.clientId) throw new Error('OpenAI 返回的登记信息与已保存的不同')

    const response = JSON.parse(
      await post(
        TOKEN_URL,
        {
          grant_type: 'authorization_code',
          client_id: clientId,
          code,
          code_verifier: verifier,
          redirect_uri: local.redirectUri,
          resource: RESOURCE
        },
        signal
      )
    ) as TokenResponse
    const tokens = toTokens(response)
    const claims = await verifyIdToken(response.id_token ?? '', clientId, nonce, signal)
    if (known && claims.sub !== known.subject)
      throw new Error('登录的不是原来的账号。要换账号，请点「使用其他账号登录」')
    signal.throwIfAborted()

    // 核对无误后才替换原来的登录
    await refreshing?.catch(() => undefined)
    store.registration = { clientId, subject: claims.sub!, email: claims.email, name: claims.name }
    store.tokens = tokens
    store.expired = false
    const first = hasPlan(tokens) && !store.welcomed
    if (first) store.welcomed = true
    await save(store)
    sendPage(page, 200, '登录完成', `可以关闭此页面，回到 ${APP_NAME}。`)
    const win = getMainWindow()
    if (win?.isMinimized()) win.restore()
    win?.focus()
    return { status: toStatus(store), first }
  } catch (e) {
    const why = signal.aborted ? signal.reason : e
    if (page)
      sendPage(page, 200, '登录未完成', `${(why as Error).message || '登录已取消'}。请回到 ${APP_NAME} 重新登录。`)
    if (why instanceof Cancelled) return null
    throw why
  } finally {
    clearTimeout(timer)
    server?.close()
    if (attempt === controller) attempt = null
  }
}

/** 退出登录：撤销令牌后清除，账号的登记保留。返回 false 表示没能通知 OpenAI 撤销 */
export async function logout(): Promise<boolean> {
  const store = await load()
  await refreshing?.catch(() => undefined)
  const { tokens, registration } = store
  // 先停止使用并清除本机上的，再通知 OpenAI
  store.tokens = undefined
  store.expired = false
  await save(store)
  let revoked = !tokens
  const token = tokens?.refresh ?? tokens?.access
  for (const wait of [0, 500, 1500]) {
    if (revoked || !token || !registration) break
    await new Promise((r) => setTimeout(r, wait))
    try {
      const token_type_hint = tokens?.refresh ? 'refresh_token' : 'access_token'
      await post(REVOKE_URL, { token, token_type_hint, client_id: registration.clientId })
      revoked = true
    } catch (e) {
      // 网络或服务器的问题才重试
      if (e instanceof OAuthError && e.status < 500) break
    }
  }
  return revoked
}

// ---------- 访问令牌 ----------
/** 刷新令牌已不能使用，须重新登录 */
const REFRESH_UNUSABLE = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
  'invalid_client'
])

const expiredError = (): Error => new Error(`ChatGPT 登录已失效，请在 ${WHERE} 中重新登录`)

let refreshing: Promise<void> | null = null

async function refresh(store: Store): Promise<void> {
  const { tokens, registration } = store
  const drop = async (code?: string): Promise<never> => {
    store.tokens = undefined
    store.expired = true
    // 登记已不存在：下次登录时重新登记
    if (code === 'invalid_client') store.registration = undefined
    await save(store).catch(() => undefined)
    notify(store)
    throw expiredError()
  }
  if (!tokens?.refresh || !registration) return drop()
  let body: string
  try {
    body = await post(TOKEN_URL, {
      grant_type: 'refresh_token',
      client_id: registration.clientId,
      refresh_token: tokens.refresh,
      resource: RESOURCE
    })
  } catch (e) {
    if (e instanceof OAuthError && REFRESH_UNUSABLE.has(e.code)) return drop(e.code)
    throw e
  }
  store.tokens = toTokens(JSON.parse(body) as TokenResponse, tokens)
  if (!hasPlan(store.tokens)) notify(store)
  // 没能写盘时本次运行中仍可使用
  await save(store).catch(() => undefined)
}

/** 有效的访问令牌，快到期时先换新；rejected 为刚被接口拒绝的令牌，须换新 */
export async function accessToken(rejected?: string): Promise<string> {
  const store = await load()
  if (!store.tokens) throw store.expired ? expiredError() : new Error(`尚未登录 ChatGPT，请在 ${WHERE} 中登录`)
  if (!hasPlan(store.tokens)) throw new Error(`没有允许使用 ChatGPT 套餐，请在 ${WHERE} 中重新授权`)
  const { access, expiresAt } = store.tokens
  if (access === rejected || expiresAt - Date.now() < REFRESH_BEFORE) {
    // 刷新令牌只能用一次：同时发出的请求共用一次换新
    refreshing ??= refresh(store).finally(() => (refreshing = null))
    try {
      await refreshing
    } catch (e) {
      // 暂时连不上而令牌还没到期：先用原来的
      if (!store.tokens || access === rejected || expiresAt <= Date.now()) throw e
    }
  }
  // 等待期间可能已退出登录
  const { tokens } = store as Store
  if (!tokens) throw expiredError()
  return tokens.access
}
