import { net, session } from 'electron'
import type { NetworkReport, NetworkTarget } from '@shared/types'

const TIMEOUT_MS = 10_000
/** 返回访问者的出口 IP 和国家代码（纯文本，每行 key=value） */
const TRACE_URL = 'https://www.cloudflare.com/cdn-cgi/trace'

const request = (url: string): Promise<Response> =>
  net.fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) })

function errorText(e: unknown): string {
  const err = e as Error
  return err.name === 'TimeoutError' ? `连接超时（${TIMEOUT_MS / 1000} 秒）` : err.message
}

async function findExit(): Promise<NetworkReport['exit']> {
  try {
    const res = await request(TRACE_URL)
    const text = await res.text()
    const field = (k: string): string => text.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] ?? ''
    if (!res.ok || !field('ip')) return { ok: false, error: `HTTP ${res.status}` }
    return { ok: true, ip: field('ip'), country: field('loc') }
  } catch (e) {
    return { ok: false, error: errorText(e) }
  }
}

async function checkTarget({ name, url }: NetworkTarget): Promise<NetworkReport['targets'][number]> {
  try {
    const via = await session.defaultSession.resolveProxy(url)
    const start = performance.now()
    const res = await request(url)
    const ms = Math.round(performance.now() - start)
    void res.body?.cancel()
    // 未带 Key 访问根路径，返回 4xx 也说明已连通；407 和 5xx 多来自代理或网关
    if (res.status === 407 || res.status >= 500) return { name, url, ok: false, error: `HTTP ${res.status}` }
    return { name, url, ok: true, ms, proxy: via === 'DIRECT' ? '' : via }
  } catch (e) {
    return { name, url, ok: false, error: errorText(e) }
  }
}

/** 用当前代理设置检查出口位置和各地址能否连通（不发送 API Key） */
export async function testNetwork(targets: NetworkTarget[]): Promise<NetworkReport> {
  const [exit, results] = await Promise.all([findExit(), Promise.all(targets.map(checkTarget))])
  return { exit, targets: results }
}
