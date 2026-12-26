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
