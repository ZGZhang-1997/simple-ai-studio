import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowUp, ScrollText, SlidersHorizontal, Square } from 'lucide-react'
import type { ChatParams } from '@shared/types'
import { selectModel, sendMessage, stopGeneration, updateParams, useApp } from '../../store/appStore'
import { countCustomParams, defaultModelParams } from '@shared/providers'
import { useUi } from '../../store/uiStore'
import ModelOptions, { modelKey, parseModelKey } from '../common/ModelOptions'
import ParamsPanel from './ParamsPanel'

/** 各会话未发送的草稿（切换标签时保留） */
const drafts = new Map<string, string>()

function fitHeight(ta: HTMLTextAreaElement): void {
  const max = window.innerHeight * 0.4
  ta.style.height = 'auto'
  ta.style.height = `${Math.min(ta.scrollHeight, max)}px`
  ta.style.overflowY = ta.scrollHeight > max ? 'auto' : 'hidden'
}

export default function Composer({
  sessionId,
  params,
  busy
}: {
  sessionId: string
  params: ChatParams
  busy: boolean
}): React.JSX.Element {
  const settings = useApp((s) => s.settings)
  const openSettings = useUi((s) => s.openSettings)
  const [text, setText] = useState(() => drafts.get(sessionId) ?? '')
  const [panelOpen, setPanelOpen] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const provider = settings.providers[params.providerId]
  const missingKey = !provider?.apiKey.trim()
  const customCount = countCustomParams(params)

  useEffect(() => {
    drafts.set(sessionId, text)
  }, [sessionId, text])

  useEffect(() => {
    // 从目录树单击打开时焦点留在目录树，这样可以直接按 Del 删除
    if (!document.activeElement?.closest('.tree')) taRef.current?.focus()
  }, [sessionId])

  useLayoutEffect(() => {
    if (taRef.current) fitHeight(taRef.current)
  }, [text])

  // 宽度随窗口和侧边栏变化，换行改变后重新计算高度
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    let width = ta.clientWidth
    const ro = new ResizeObserver(() => {
      if (ta.clientWidth === width) return
      width = ta.clientWidth
      fitHeight(ta)
    })
    ro.observe(ta)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!panelOpen) return
    const onDown = (e: MouseEvent): void => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setPanelOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setPanelOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [panelOpen])

  const send = (): void => {
    if (busy || !text.trim()) return
    void sendMessage(sessionId, text)
    setText('')
    drafts.delete(sessionId)
  }

  return (
    <div className="composer">
      {missingKey && (
        <div className="composer-warn">
          <AlertTriangle size="1em" />
          <span>尚未配置 {provider?.name ?? params.providerId} 的 API Key。</span>
          <button className="link-btn" onClick={() => {
              useUi.setState({ settingsProvider: params.providerId })
              openSettings('provider')
            }}>
            前往设置
          </button>
        </div>
      )}
      <div className="composer-box">
        <textarea
          ref={taRef}
          className="composer-input"
          placeholder="输入消息，Enter 发送，Shift+Enter 换行"
          value={text}
          rows={1}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="composer-bar">
          <select
            className="chip-select"
            title="模型"
            value={modelKey(params.providerId, params.model)}
            onChange={(e) => {
              const m = parseModelKey(e.target.value)
              selectModel(sessionId, m.providerId, m.model)
            }}
          >
            <ModelOptions settings={settings} providerId={params.providerId} model={params.model} />
          </select>

          <div className="chip-with-icon" title="系统提示词">
            <ScrollText size="0.95em" />
            <select
              className="chip-select"
              value={params.systemPromptId ?? ''}
              onChange={(e) => {
                if (e.target.value === '__manage__') openSettings('prompts')
                else updateParams(sessionId, { systemPromptId: e.target.value || null })
              }}
            >
              <option value="">无系统提示词</option>
              {settings.systemPrompts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="__manage__">管理系统提示词…</option>
            </select>
          </div>

          <div className="params-anchor" ref={panelRef}>
            <button
              className={`chip-btn${panelOpen ? ' active' : ''}`}
              onClick={() => setPanelOpen((v) => !v)}
              title="调用参数"
            >
              <SlidersHorizontal size="0.95em" />
              <span>参数{customCount > 0 ? ` · ${customCount}` : ''}</span>
            </button>
            {panelOpen && (
              <div className="popover params-popover">
                <div className="popover-head">
                  <span>调用参数</span>
                  <button
                    className="link-btn"
                    onClick={() => updateParams(sessionId, provider?.params ?? defaultModelParams(params.providerId))}
                  >
                    恢复为默认参数
                  </button>
                </div>
                <ParamsPanel
                  providerId={params.providerId}
                  params={params}
                  onChange={(patch) => updateParams(sessionId, patch)}
                />
              </div>
            )}
          </div>

          <div className="spacer" />
          {busy ? (
            <button className="send-btn stop" title="停止生成" onClick={() => stopGeneration(sessionId)}>
              <Square size="0.9em" fill="currentColor" />
            </button>
          ) : (
            <button className="send-btn" title="发送 (Enter)" disabled={!text.trim()} onClick={send}>
              <ArrowUp size="1.1em" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
