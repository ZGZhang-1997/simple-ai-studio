import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Brain,
  ChevronDown,
  ChevronUp,
  Eye,
  Globe,
  Link2,
  Link2Off,
  Paperclip,
  PenLine,
  Play,
  RotateCcw,
  Trash2,
  X
} from 'lucide-react'
import { OAUTH_PROVIDERS, USAGE_LIMIT_CODE } from '@shared/providers'
import type { Turn } from '@shared/types'
import { deleteTurn, regenerate, setReplyText, setTurnExcluded, toggleAuxTurn, toggleTurn } from '../../store/appStore'
import { alertDialog, confirmDialog, useUi } from '../../store/uiStore'
import { promptLabel } from '../../lib/turns'
import FileChip from './FileChip'
import Markdown from './Markdown'
import ReplyImage from './ReplyImage'
import ReplyToc from './ReplyToc'

interface Props {
  sessionId: string
  turn: Turn
  expanded: boolean
  /** 本会话是否有请求正在生成 */
  busy: boolean
  /** 在回复左侧显示目录 */
  showToc: boolean
  /** 显示在辅助窗口中（只读）时为主会话的 ID：展开状态与主会话区分开，不显示修改这一轮的按钮 */
  auxOf?: string
}

const fmtTime = (t: number): string =>
  new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

function TurnItemImpl({ sessionId, turn, expanded, busy, showToc, auxOf }: Props): React.JSX.Element {
  const { user, model } = turn
  /** 点「重新生成」后编辑中的提问；null 为未在编辑 */
  const [draft, setDraft] = useState<string | null>(null)
  const editRef = useRef<HTMLTextAreaElement>(null)
  const toggle = (): void => {
    setDraft(null)
    if (auxOf) toggleAuxTurn(auxOf, turn.id)
    else toggleTurn(sessionId, turn.id)
  }
  const bodyRef = useRef<HTMLDivElement>(null)
  const editing = draft !== null
  const canStart = editing && !busy && (!!draft.trim() || !!user.files?.length)
  const start = (): void => {
    if (!canStart) return
    setDraft(null)
    void regenerate(sessionId, turn.id, draft)
  }

  /** 在提问框的空白处按下鼠标的位置；在文字、按钮、编辑框、文件上按下时为 null */
  const blankDown = useRef<{ x: number; y: number } | null>(null)
  const onBlank = (e: React.MouseEvent): boolean => {
    const el = e.target as HTMLElement
    if (el.closest('button, textarea, .user-text > span, .msg-time, .excluded-tag, .file-chip')) return false
    // 很长的提问在框内滚动时，滚动条不算空白处
    return !(el.classList.contains('user-text') && e.nativeEvent.offsetX >= el.clientWidth)
  }
  /** 点提问框的空白处：编辑时相当于「取消」，否则相当于「收起」。拖动选择文字后在空白处松开、双击的第二下不算 */
  const onBlankClick = (e: React.MouseEvent): void => {
    const d = blankDown.current
    blankDown.current = null
    if (!d || e.detail > 1 || !onBlank(e) || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return
    if (editing) setDraft(null)
    else toggle()
  }

  // 编辑框随内容增高（最高 40vh，之后滚动）
  useLayoutEffect(() => {
    const el = editRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [draft])
  const streaming = model.status === 'streaming'
  const excluded = !!turn.excluded

  /** 正文处显示的是原始文本的编辑框；收起后再展开、重新生成后恢复为渲染后的显示 */
  const [raw, setRaw] = useState(false)
  const rawRef = useRef<HTMLTextAreaElement>(null)
  /** 切换前，停在顶部的提问的下边缘在正文中的位置（比例），切换后滚动到同样的位置；正文开头可见时不滚动 */
  const rawAt = useRef<number | null>(null)
  useEffect(() => {
    if (!expanded || streaming) setRaw(false)
  }, [expanded, streaming])
  const replyBox = (): { box: DOMRect; line: number; scroll: HTMLElement } | null => {
    const el = rawRef.current ?? bodyRef.current
    const prompt = el?.closest('.turn')?.querySelector('.user-sticky')
    const scroll = el?.closest<HTMLElement>('.chat-scroll')
    if (!el || !prompt || !scroll) return null
    return { box: el.getBoundingClientRect(), line: prompt.getBoundingClientRect().bottom, scroll }
  }
  const switchRaw = (): void => {
    const r = replyBox()
    rawAt.current = r && r.box.top < r.line && r.box.height ? (r.line - r.box.top) / r.box.height : null
    setRaw(!raw)
  }
  useLayoutEffect(() => {
    const at = rawAt.current
    rawAt.current = null
    if (at === null) return
    // 显示之前再调整：左侧的目录这时才加上，正文的宽度和高度随之改变
    const raf = requestAnimationFrame(() => {
      const r = replyBox()
      if (r) r.scroll.scrollTop += r.box.top + at * r.box.height - r.line
    })
    return () => cancelAnimationFrame(raf)
  }, [raw])
  const tag = excluded && (
    <span className="excluded-tag" title="这一轮不会作为上下文传给模型，只作记录">
      不作为上下文
    </span>
  )

  if (!expanded) {
    return (
      // key 与展开时不同：切换时不复用同一个元素，以免残留的悬停提示带到展开后的内容上
      <div
        key="collapsed"
        className={`turn collapsed${excluded ? ' excluded' : ''}`}
        data-turn={turn.id}
        // 双击展开后的空白处收起时，第二下不再展开
        onClick={(e) => e.detail <= 1 && toggle()}
      >
        {tag}
        <div className="collapsed-text">{promptLabel(turn)}</div>
        {!!user.files?.length && (
          <span className="collapsed-files" title={user.files.map((f) => f.name).join('\n')}>
            <Paperclip size="0.9em" />
            {user.files.length}
          </span>
        )}
        {model.status === 'error' && <AlertCircle className="collapsed-flag error" size="1em" />}
        {streaming && <span className="dots small" />}
        <button className="expand-btn" title="展开">
          <ChevronDown size="1em" />
          <span>展开</span>
        </button>
      </div>
    )
  }

  const u = model.usage
  const usageText = u
    ? [
        u.promptTokens != null && `输入 ${u.promptTokens}`,
        u.outputTokens != null && `输出 ${u.outputTokens}`,
        u.thoughtsTokens && `思考 ${u.thoughtsTokens}`,
        u.totalTokens != null && `总数 ${u.totalTokens}`
      ]
        .filter(Boolean)
        .join(' · ')
    : ''

  return (
    <div key="expanded" className={`turn${excluded ? ' excluded' : ''}`} data-turn={turn.id}>
      <div className="user-sticky">
        <div
          className={`msg user-msg${editing ? ' editing' : ''}`}
          onMouseDown={(e) => {
            // 右键菜单打开时点空白处只是关闭菜单
            const pressed = e.button === 0 && !useUi.getState().menu && onBlank(e)
            blankDown.current = pressed ? { x: e.clientX, y: e.clientY } : null
          }}
          onClick={onBlankClick}
        >
          <div className="user-head">
            {editing ? (
              <textarea
                ref={editRef}
                className="user-edit"
                rows={1}
                value={draft}
                autoFocus
                onFocus={(e) =>
                  e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)
                }
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault()
                    start()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setDraft(null)
                  }
                }}
                spellCheck={false}
              />
            ) : (
              <div className="user-text">
                <span>{user.text}</span>
              </div>
            )}
            <button className="mini-btn collapse-btn" title="收起" onClick={toggle}>
              <ChevronUp size="1em" />
              <span>收起</span>
            </button>
          </div>
          {!!user.files?.length && (
            <div className="file-list turn-files">
              {user.files.map((f) => (
                <FileChip
                  key={f.id}
                  name={f.name}
                  size={f.size}
                  kind={f.kind}
                  onOpen={() =>
                    void window.api
                      .openFile(sessionId, f.id, f.name)
                      .catch(() => alertDialog('无法打开文件', `「${f.name}」已丢失或无法打开。`))
                  }
                />
              ))}
            </div>
          )}
          <div className="user-foot">
            <span className="msg-time">{fmtTime(user.createdAt)}</span>
            {tag}
            <div className="spacer" />
            {!auxOf && editing && (
              <>
                <button
                  className="mini-btn"
                  title="用修改后的提问重新生成（Ctrl+Enter），忽略此轮对话之后的对话"
                  disabled={!canStart}
                  onClick={start}
                >
                  <Play size="1em" />
                  <span>开始生成</span>
                </button>
                <button className="mini-btn cancel-btn" title="不重新生成（Esc）" onClick={() => setDraft(null)}>
                  <X size="1em" />
                  <span>取消</span>
                </button>
              </>
            )}
            {!auxOf && !editing && !busy && (
              <button className="mini-btn" title="重新生成时忽略此轮对话之后的对话" onClick={() => setDraft(user.text)}>
                <RotateCcw size="1em" />
                <span>重新生成</span>
              </button>
            )}
            {!auxOf && !streaming && (raw || model.text || model.status !== 'error') && (
              <button
                className="mini-btn"
                title={raw ? '显示渲染后的回复' : '编辑模型返回的原始文本，修改自动保存'}
                onClick={switchRaw}
              >
                {raw ? <Eye size="1em" /> : <PenLine size="1em" />}
                <span>{raw ? '查看渲染文本' : '编辑原始文本'}</span>
              </button>
            )}
            {!auxOf && !streaming && (
              <button
                className="mini-btn"
                title={
                  excluded ? '之后的对话重新带上这一轮的提问和回复' : '之后的对话不再带上这一轮的提问和回复，只作记录'
                }
                onClick={() => setTurnExcluded(sessionId, turn.id, !excluded)}
              >
                {excluded ? <Link2 size="1em" /> : <Link2Off size="1em" />}
                <span>{excluded ? '恢复作为上下文' : '不作为上下文传入'}</span>
              </button>
            )}
            {!auxOf && !streaming && (
              <button
                className="mini-btn"
                title="删除此轮问答"
                onClick={async () => {
                  if (
                    await confirmDialog('删除本轮对话', '将删除这一轮的提问与回复。', { danger: true, okText: '删除' })
                  ) {
                    deleteTurn(sessionId, turn.id)
                  }
                }}
              >
                <Trash2 size="1em" />
                <span>删除此轮问答</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="model-wrap">
        <div className="msg model-msg">
          <div className="msg-model">{model.modelId}</div>

          {model.thoughts && (
            // 默认收起，点击展开
            <details className="thoughts">
              <summary>
                <Brain size="1em" /> {streaming && !model.text ? '思考中…' : '思考过程'}
              </summary>
              <Markdown text={model.thoughts} streaming={streaming} />
            </details>
          )}

          {raw ? (
            <textarea
              ref={rawRef}
              className="raw-edit"
              aria-label="回复的原始文本"
              // 编辑框中的换行总是 \n，须与之一致，否则光标会跳到末尾
              value={model.text.replace(/\r\n?/g, '\n')}
              onChange={(e) => setReplyText(sessionId, turn.id, e.target.value)}
              spellCheck={false}
            />
          ) : model.text ? (
            <div className="reply-body" ref={bodyRef}>
              <Markdown text={model.text} streaming={streaming} />
            </div>
          ) : streaming ? (
            <div className="waiting">
              <span className="dots" />
            </div>
          ) : null}

          {model.images?.map((img, i) => (
            <ReplyImage key={i} img={img} index={i} />
          ))}

          {model.status === 'error' && (
            <div className="error-box">
              <AlertCircle size="1.05em" />
              <span>{model.error || '请求失败'}</span>
              {model.errorCode === USAGE_LIMIT_CODE && (
                <button
                  className="link-btn"
                  onClick={() => void window.api.openExternal(OAUTH_PROVIDERS['openai-oauth'].usageUrl)}
                >
                  管理用量
                </button>
              )}
            </div>
          )}
          {model.status === 'stopped' && <div className="note">— 已停止生成 —</div>}

          {model.sources && model.sources.length > 0 && (
            <div className="sources">
              <div className="sources-title">
                <Globe size="0.95em" /> 参考来源
              </div>
              {model.sources.map((s, i) => (
                <a
                  key={s.uri}
                  href={s.uri}
                  className="source-link"
                  title={s.uri}
                  onClick={(e) => {
                    e.preventDefault()
                    void window.api.openExternal(s.uri)
                  }}
                >
                  {i + 1}. {s.title}
                </a>
              ))}
            </div>
          )}

          {usageText && <div className="usage">token数： {usageText}</div>}
        </div>
        {/* 放在正文之后，读取标题时正文的 ref 已经挂上；由样式排到左侧 */}
        {showToc && !raw && <ReplyToc bodyRef={bodyRef} text={model.text} />}
      </div>
    </div>
  )
}

export default memo(TurnItemImpl)
