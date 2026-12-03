/** 从错误响应中提取可读的信息 */
export async function readError(res: Response): Promise<string> {
  const body = await res.text().catch(() => '')
  try {
    const j = JSON.parse(body)
    const msg = j?.error?.message ?? j?.[0]?.error?.message
    if (msg) return `HTTP ${res.status}: ${msg}`
  } catch {
    /* 非 JSON */
  }
  return `HTTP ${res.status} ${res.statusText}${body ? `: ${body.slice(0, 500)}` : ''}`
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
