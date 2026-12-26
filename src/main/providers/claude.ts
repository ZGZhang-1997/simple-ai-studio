import Anthropic from '@anthropic-ai/sdk'
import { net } from 'electron'
import { claudeVersion, effectiveThinkingLevel } from '@shared/providers'
import type { ChatHistoryItem, ChatParams, ChatRequest, ProviderConfig, Usage } from '@shared/types'
import { fileText, prepareSegments } from './attachments'
import { codeNote, imageType, loadCodeFiles, outputNote, type CodeFile } from './codeExecution'
import { apiBase, apiKey } from './http'
import type { ChatProvider, EmitFn } from './types'

/** 联网工具较多时服务端会中途暂停（pause_turn），最多续接的次数 */
const MAX_CONTINUES = 10

/** 官方 SDK；请求经 Electron 发出，使用程序的代理设置 */
function createClient(config: ProviderConfig): Anthropic {
  const key = apiKey(config)
  return new Anthropic({
    // 自定义厂商可以没有 Key；为空时 SDK 会去找本机的其他凭据，所以给出占位的内容，再去掉请求头
    apiKey: key || 'none',
    // 不读取环境变量中的其他凭据
    authToken: null,
    // SDK 用 Authorization 传 Key，而其他厂商的服务有的只认 x-api-key：两种都带上
    ...(config.protocol ? { defaultHeaders: key ? { 'x-api-key': key } : { Authorization: null } } : {}),
    // SDK 自己加上 /v1/messages
    baseURL: apiBase(config).replace(/\/v1$/, ''),
    fetch: (url, init) => net.fetch(url as string, init as RequestInit)
  })
}

/** SDK 的错误转为与其他厂商一致的提示 */
function readableError(e: unknown): unknown {
  // 网络错误的原因（如代理连接失败）在 cause 中
  if (e instanceof Anthropic.APIConnectionError) return e.cause instanceof Error ? e.cause : e
  if (e instanceof Anthropic.APIError) {
    const message = (e.error as { error?: { message?: string } } | undefined)?.error?.message ?? e.message
    return new Error(e.status ? `HTTP ${e.status}: ${message}` : message)
  }
  return e
}

async function userContent(sessionId: string, h: ChatHistoryItem): Promise<Anthropic.ContentBlockParam[]> {
  const segments = await prepareSegments(sessionId, 'claude', h)
  return segments.map((s): Anthropic.ContentBlockParam => {
    if (s.type === 'text') return { type: 'text', text: s.text }
    const { att } = s
    if (att.kind === 'text') return { type: 'text', text: fileText(s.data) }
    const data = s.data.toString('base64')
    if (att.kind === 'pdf') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    const media_type = att.mimeType as Anthropic.Base64ImageSource['media_type']
    return { type: 'image', source: { type: 'base64', media_type, data } }
  })
}

/** 之前的回复只传正文：思考内容和搜索结果与产生它们的上下文绑定，删改、忽略轮次或换模型后不能再传 */
async function buildMessages(req: ChatRequest): Promise<Anthropic.MessageParam[]> {
  const out: Anthropic.MessageParam[] = []
  for (const h of req.history) {
    if (h.role === 'user') out.push({ role: 'user', content: await userContent(req.sessionId, h) })
    else if (h.text.trim()) out.push({ role: 'assistant', content: h.text })
  }
  // 缓存到最后一条提问为止的内容，下一轮重复的部分按缓存价计费
  const last = out[out.length - 1]?.content
  if (Array.isArray(last)) {
    const block = last[last.length - 1]
    if (block?.type === 'text' || block?.type === 'image' || block?.type === 'document') {
      block.cache_control = { type: 'ephemeral' }
    }
  }
  return out
}

function buildOptions(params: ChatParams): Omit<Anthropic.MessageStreamParams, 'messages'> {
  const version = claudeVersion(params.model)
  // 4.6 起由模型自行决定思考多少，并支持先筛选再读取网页的新版工具
  const modern = version >= 406
  const tools: Anthropic.ToolUnion[] = []
  if (params.claudeSearch) {
    tools.push({ type: modern ? 'web_search_20260318' : 'web_search_20250305', name: 'web_search' })
  }
  if (params.claudeFetch) {
    tools.push({ type: modern ? 'web_fetch_20260318' : 'web_fetch_20250910', name: 'web_fetch' })
  }
  if (params.claudeCode) {
    tools.push({ type: modern ? 'code_execution_20260521' : 'code_execution_20250825', name: 'code_execution' })
  }
  const effort = effectiveThinkingLevel(params) as Anthropic.OutputConfig['effort']
  return {
    model: params.model,
    // 必填，取模型允许的上限（包含思考部分）
    max_tokens: modern ? 128_000 : version >= 405 ? 64_000 : 32_000,
    // 默认不返回思考内容，需要明确要求
    ...(modern ? { thinking: { type: 'adaptive', display: 'summarized' } } : {}),
    ...(effort ? { output_config: { effort } } : {}),
    ...(tools.length ? { tools } : {})
  }
}

/** 搜索和读网页的进度，显示在思考过程中 */
function toolProgress(block: Anthropic.ServerToolUseBlock): string {
  const input = (block.input ?? {}) as { query?: string; url?: string }
  if (block.name === 'web_search' && input.query) return `[联网搜索] ${input.query}`
  if (block.name === 'web_fetch' && input.url) return `[读取网页] ${input.url}`
  return ''
}

/** 文件的扩展名对应的代码语言；HTML、SVG 等不写明，避免显示为图表 */
const fileLang = (path: string): string =>
  ({ py: 'python', sh: 'bash', js: 'javascript', json: 'json', sql: 'sql', r: 'r' })[path.split('.').pop() ?? ''] ??
  'text'

/** 代码执行工具的调用：运行代码或命令，写入、修改文件 */
function codeCall(block: Anthropic.ServerToolUseBlock): string {
  const input = (block.input ?? {}) as Record<string, string | undefined>
  if (block.name === 'code_execution' && input.code) return codeNote('python', input.code)
  if (block.name === 'bash_code_execution' && input.command) return codeNote('bash', input.command)
  if (block.name === 'text_editor_code_execution' && input.path) {
    const { command, path } = input
    if (command === 'create') return codeNote(fileLang(path), input.file_text ?? '', `[写入文件] ${path}`)
    if (command === 'str_replace') {
      const lines = (mark: string, text = ''): string => text.replace(/^/gm, mark)
      return codeNote('diff', `${lines('- ', input.old_str)}\n${lines('+ ', input.new_str)}`, `[修改文件] ${path}`)
    }
    return `[查看文件] ${path}`
  }
  return ''
}

type CodeResult =
  | Anthropic.CodeExecutionToolResultBlock
  | Anthropic.BashCodeExecutionToolResultBlock
  | Anthropic.TextEditorCodeExecutionToolResultBlock

/** 代码执行的结果；读写文件成功时不显示 */
function codeResult({ content }: CodeResult): string {
  if ('error_code' in content) return outputNote(content.error_code, true)
  if (!('return_code' in content)) return ''
  const output = [('stdout' in content && content.stdout) || '', content.stderr].filter(Boolean).join('\n')
  return outputNote(output, content.return_code !== 0)
}

function addUsage(total: Usage | undefined, u: Anthropic.Usage): Usage {
  const prompt = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
  const thoughts = u.output_tokens_details?.thinking_tokens ?? 0
  return {
    promptTokens: (total?.promptTokens ?? 0) + prompt,
    // output_tokens 包含思考部分，与其他厂商的统计口径统一为不含思考
    outputTokens: (total?.outputTokens ?? 0) + u.output_tokens - thoughts,
    thoughtsTokens: (total?.thoughtsTokens ?? 0) + thoughts,
    totalTokens: (total?.totalTokens ?? 0) + prompt + u.output_tokens
  }
}

/** 代码生成的文件；查不到名称时由取回内容时报错 */
async function codeFile(client: Anthropic, id: string, signal: AbortSignal): Promise<CodeFile> {
  const info = await client.files.retrieveMetadata(id, null, { signal }).catch(() => null)
  return {
    name: info?.filename ?? id,
    mimeType: info ? imageType(info.filename) : 'image/png',
    load: async (s) => {
      const res = await client.files.download(id, null, { signal: s }).catch((e) => Promise.reject(readableError(e)))
      return res.arrayBuffer()
    }
  }
}

async function streamReply(req: ChatRequest, emit: EmitFn, signal: AbortSignal): Promise<void> {
  const { requestId, params } = req
  const client = createClient(req.provider)
  const options = buildOptions(params)
  const messages = await buildMessages(req)

  let usage: Usage | undefined
  let finishReason: string | undefined
  let container: string | undefined
  /** 引用或读取过的网页；一个也没有引用时列出搜索到的 */
  const cited = new Map<string, string>()
  const found = new Map<string, string>()
  let gotText = false
  let gotThought = false
  /** 当前文字与之前的文字之间隔着工具调用等内容：另起一段 */
  let textBreak = false

  /** 代码执行：联网搜索的新版工具也用代码筛选网页，这些代码（其中调用了搜索的）不显示 */
  const pendingCode = new Map<string, string>()
  const searchCode = new Set<string>()
  /** 代码生成的文件 */
  const fileIds: string[] = []

  const emitThought = (thought: string, newBlock: boolean): void => {
    emit({ requestId, type: 'delta', thought: newBlock && gotThought ? `\n\n${thought}` : thought })
    gotThought = true
  }

  for (let i = 0; i <= MAX_CONTINUES; i++) {
    const stream = client.messages.stream(
      {
        ...options,
        messages,
        ...(req.systemInstruction?.trim() ? { system: req.systemInstruction } : {}),
        ...(container ? { container } : {})
      },
      { signal }
    )
    let newThought = false
    for await (const e of stream) {
      if (e.type === 'content_block_start') {
        const block = e.content_block
        if (block.type === 'thinking') newThought = true
        if (block.type !== 'text') textBreak = gotText
        if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
          for (const r of block.content) found.set(r.url, r.title || r.url)
        }
        if (block.type === 'web_fetch_tool_result' && block.content.type === 'web_fetch_result') {
          cited.set(block.content.url, block.content.content.title || block.content.url)
        }
        if (
          params.claudeCode &&
          (block.type === 'code_execution_tool_result' ||
            block.type === 'bash_code_execution_tool_result' ||
            block.type === 'text_editor_code_execution_tool_result')
        ) {
          const code = pendingCode.get(block.tool_use_id)
          const result = codeResult(block)
          if (!searchCode.has(block.tool_use_id)) {
            if (code) emitThought(code, true)
            if (result) emitThought(result, true)
          }
          if ('return_code' in block.content) fileIds.push(...block.content.content.map((f) => f.file_id))
        }
      } else if (e.type === 'content_block_delta') {
        const { delta } = e
        if (delta.type === 'text_delta' && delta.text) {
          emit({ requestId, type: 'delta', text: textBreak ? `\n\n${delta.text}` : delta.text })
          gotText = true
          textBreak = false
        } else if (delta.type === 'thinking_delta' && delta.thinking) {
          emitThought(delta.thinking, newThought)
          newThought = false
        } else if (delta.type === 'citations_delta' && delta.citation.type === 'web_search_result_location') {
          cited.set(delta.citation.url, delta.citation.title || delta.citation.url)
        }
      } else if (e.type === 'content_block_stop') {
        const block = stream.currentMessage?.content[e.index]
        if (block?.type !== 'server_tool_use') continue
        if (block.caller && block.caller.type !== 'direct') searchCode.add(block.caller.tool_id)
        const code = params.claudeCode ? codeCall(block) : ''
        // 到得出结果时才知道是不是筛选网页的代码
        if (block.name === 'code_execution') pendingCode.set(block.id, code)
        const progress = toolProgress(block) || (block.name === 'code_execution' ? '' : code)
        if (progress) emitThought(progress, true)
      }
    }
    const message = await stream.finalMessage()
    usage = addUsage(usage, message.usage)
    finishReason = message.stop_reason ?? undefined
    if (finishReason === 'refusal') {
      const reason = message.stop_details?.explanation
      throw new Error(
        `${req.provider.name} 的安全策略拒绝了这次请求${reason ? `：${reason}` : ''}。可以修改提问，或换用其他模型重新生成。`
      )
    }
    if (finishReason !== 'pause_turn') break
    // 原样带上已有的内容继续
    messages.push({ role: 'assistant', content: message.content })
    container = message.container?.id
  }

  const files = await Promise.all(fileIds.map((id) => codeFile(client, id, signal)))
  const { images, notes } = await loadCodeFiles(files, signal)
  for (const image of images) emit({ requestId, type: 'delta', image })
  for (const note of notes) emitThought(note, true)

  if (!gotText && !images.length && finishReason !== 'end_turn') {
    throw new Error(
      finishReason === 'max_tokens'
        ? '模型未返回内容：思考过程已达到输出长度上限'
        : finishReason === 'model_context_window_exceeded'
          ? '模型未返回内容：对话已达到模型的上下文长度上限'
          : `模型未返回内容（结束原因：${finishReason ?? '连接提前中断'}）`
    )
  }
  const sources = [...(cited.size ? cited : found)].map(([uri, title]) => ({ uri, title }))
  emit({ requestId, type: 'done', usage, finishReason, sources })
}

export const claudeProvider: ChatProvider = {
  id: 'claude',

  async listModels(config) {
    try {
      const out: { id: string; name: string }[] = []
      for await (const m of createClient(config).models.list({ limit: 1000 })) {
        out.push({ id: m.id, name: m.display_name || m.id })
      }
      return out
    } catch (e) {
      throw readableError(e)
    }
  },

  async streamChat(req, emit, signal) {
    try {
      await streamReply(req, emit, signal)
    } catch (e) {
      throw readableError(e)
    }
  },

  async test(config, model) {
    try {
      const message = await createClient(config).messages.create({
        model,
        max_tokens: 1024,
        messages: [{ role: 'user', content: 'Hi' }]
      })
      const text = message.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
      return text.trim() || '(连接成功)'
    } catch (e) {
      throw readableError(e)
    }
  }
}
