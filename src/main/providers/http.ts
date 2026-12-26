import { PROVIDERS } from '@shared/providers'
import type { ProviderConfig } from '@shared/types'

/** API 地址（去掉末尾的 /）；没有填写时用默认地址，自定义厂商没有默认地址 */
export function apiBase(config: ProviderConfig): string {
  const base = (config.baseUrl.trim() || PROVIDERS[config.id]?.baseUrl || '').replace(/\/+$/, '')
  if (!base) throw new Error(`尚未填写 ${config.name} 的 API 地址，请在 设置 → 模型api配置 中填写`)
  if (!/^https?:\/\//i.test(base)) throw new Error(`${config.name} 的 API 地址应以 https:// 或 http:// 开头`)
  return base
}

/** API Key；自定义厂商可以不填（如在本机运行的模型），此时为空 */
export function apiKey(config: ProviderConfig): string {
  const key = config.apiKey.trim()
  if (!key && !config.protocol) {
    throw new Error(`尚未配置 ${config.name} API Key，请在 设置 → 模型api配置 中填写`)
  }
  return key
}

/** 用 Authorization 传 API Key 的请求头 */
export function bearer(config: ProviderConfig): Record<string, string> {
  const key = apiKey(config)
  return key ? { Authorization: `Bearer ${key}` } : {}
}

/** 错误说明：各厂商放在 error.message、error、message 或 msg 中 */
export function errorMessage(body: string): string | undefined {
  try {
    const j = JSON.parse(body)
    const e = Array.isArray(j) ? j[0] : j
    const msg = e?.error?.message ?? e?.error ?? e?.message ?? e?.msg
    return typeof msg === 'string' && msg ? msg : undefined
  } catch {
    return undefined
  }
}

/** 从错误响应中提取可读的信息 */
export async function readError(res: Response): Promise<string> {
  const body = await res.text().catch(() => '')
  const msg = errorMessage(body)
  if (msg) return `HTTP ${res.status}: ${msg}`
  return `HTTP ${res.status} ${res.statusText}${body ? `: ${body.slice(0, 500)}` : ''}`
}

/** 读取 JSON 响应；GLM 的错误可能以 HTTP 200 返回：{"code":401,"msg":"…","success":false} */
export async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(await readError(res))
  const body = await res.text()
  const j = JSON.parse(body)
  if (j.error || j.success === false) throw new Error(errorMessage(body) ?? body.slice(0, 500))
  return j
}

/** 流式请求的返回内容；请求失败，或返回的不是数据流时抛出其中的错误说明 */
export async function streamBody(res: Response): Promise<ReadableStream<Uint8Array>> {
  if (!res.ok || !res.body) throw new Error(await readError(res))
  if (/\bjson\b/i.test(res.headers.get('content-type') ?? '')) {
    // GLM 的错误可能以 HTTP 200 返回
    const body = await res.text()
    throw new Error(errorMessage(body) ?? `接口没有返回数据流：${body.slice(0, 500)}`)
  }
  return res.body
}

/** 逐行解析 SSE 流，对每个 data: 负载调用 onData */
export async function readSse(
  body: ReadableStream<Uint8Array>,
  onData: (data: string) => void
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let dataLines: string[] = []
  const flushEvent = (): void => {
    if (dataLines.length) {
      onData(dataLines.join('\n'))
      dataLines = []
    }
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '')
      buf = buf.slice(idx + 1)
      if (line === '') flushEvent()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
  }
  buf += decoder.decode()
  if (buf.startsWith('data:')) dataLines.push(buf.slice(5).trimStart())
  flushEvent()
}
