import { net } from 'electron'
import type { NetworkExit } from '@shared/types'

const TIMEOUT_MS = 10_000
/** 返回访问者的出口 IP 和国家代码（纯文本，每行 key=value） */
const TRACE_URL = 'https://www.cloudflare.com/cdn-cgi/trace'

function errorText(e: unknown): string {
  const err = e as Error
  return err.name === 'TimeoutError' ? `连接超时（${TIMEOUT_MS / 1000} 秒）` : err.message
}

/** 用当前的代理设置查询出口 IP 和地区 */
export async function testNetwork(): Promise<NetworkExit> {
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS)
    const res = await net.fetch(TRACE_URL, { cache: 'no-store', credentials: 'omit', signal })
    const text = await res.text()
    const field = (k: string): string => text.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] ?? ''
    if (!res.ok || !field('ip')) return { ok: false, error: `HTTP ${res.status}` }
    return { ok: true, ip: field('ip'), country: field('loc') }
  } catch (e) {
    return { ok: false, error: errorText(e) }
  }
}
