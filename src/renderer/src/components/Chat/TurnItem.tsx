import { memo } from 'react'
import { AlertCircle, Brain, ChevronDown, ChevronUp, Globe, RotateCcw, Sparkles, Trash2 } from 'lucide-react'
import type { Turn } from '@shared/types'
import { deleteTurn, regenerate, toggleTurn } from '../../store/appStore'
import { confirmDialog } from '../../store/uiStore'
import Markdown, { CopyButton } from './Markdown'

interface Props {
  sessionId: string
  turn: Turn
  expanded: boolean
  isLast: boolean
  /** 本会话是否有请求正在生成 */
  busy: boolean
}

const fmtTime = (t: number): string =>
  new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

function TurnItemImpl({ sessionId, turn, expanded, isLast, busy }: Props): React.JSX.Element {
  const { user, model } = turn
  const streaming = model.status === 'streaming'

  if (!expanded) {
    return (
      <div className="turn collapsed" onClick={() => toggleTurn(sessionId, turn.id)} title="点击展开">
        <span className="role-badge user">你</span>
        <div className="collapsed-text">{user.text}</div>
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
        u.thoughtsTokens && `思考 ${u.thoughtsTokens}`
      ]
        .filter(Boolean)
        .join(' · ')
    : ''

  return (
    <div className="turn">
      <div className="msg user-msg">
        <div className="msg-head">
          <span className="role-badge user">你</span>
          <span className="msg-time">{fmtTime(user.createdAt)}</span>
          <div className="msg-head-actions">
            <CopyButton text={user.text} />
            <button className="mini-btn" title="收起" onClick={() => toggleTurn(sessionId, turn.id)}>
              <ChevronUp size="1em" />
              <span>收起</span>
            </button>
          </div>
        </div>
        <div className="user-text">{user.text}</div>
      </div>

      <div className="msg model-msg">
        <div className="msg-head">
          <span className="role-badge model">
            <Sparkles size="0.95em" />
          </span>
          <span className="msg-model">{model.modelId}</span>
        </div>

        {model.thoughts && (
          <details className="thoughts" open={streaming && !model.text}>
            <summary>
              <Brain size="1em" /> 思考过程
            </summary>
            <Markdown text={model.thoughts} />
          </details>
        )}

        {model.text ? (
          <Markdown text={model.text} />
        ) : streaming ? (
          <div className="waiting">
            <span className="dots" />
          </div>
        ) : null}

        {model.images?.map((img, i) => (
          <img key={i} className="reply-image" src={`data:${img.mimeType};base64,${img.data}`} alt={`图片 ${i + 1}`} />
        ))}

        {model.status === 'error' && (
          <div className="error-box">
            <AlertCircle size="1.05em" />
            <span>{model.error || '请求失败'}</span>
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

        {!streaming && (
          <div className="msg-actions">
            {model.text && <CopyButton text={model.text} label="复制" />}
            {isLast && !busy && (
              <button className="mini-btn" title="重新生成" onClick={() => regenerate(sessionId, turn.id)}>
                <RotateCcw size="1em" />
                <span>重新生成</span>
              </button>
            )}
            <button
              className="mini-btn"
              title="删除本轮"
              onClick={async () => {
                if (await confirmDialog('删除本轮对话', '将删除这一轮的提问与回复。', { danger: true, okText: '删除' })) {
                  deleteTurn(sessionId, turn.id)
                }
              }}
            >
              <Trash2 size="1em" />
              <span>删除</span>
            </button>
            {usageText && <span className="usage">{usageText} tokens</span>}
          </div>
        )}
      </div>
    </div>
  )
}

export default memo(TurnItemImpl)
