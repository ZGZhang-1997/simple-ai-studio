import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ArrowUp, Gauge, Paperclip, ScrollText, SlidersHorizontal, Square } from 'lucide-react'
import type { ChatParams, PendingFile } from '@shared/types'
import { fileRules, fileSupported, SUPPORTED_TEXT } from '@shared/attachments'
import { pinTab, sendMessage, setFileDialogDir, stopGeneration, updateParams, useApp } from '../../store/appStore'
import { draftFiles, drafts, joinDraft, onAppendDraft } from '../../lib/drafts'
import { isModKey, MOD_KEY } from '../../lib/platform'
import { useFitRow } from '../../lib/useFitRow'
import { countCustomParams, OAUTH_PROVIDERS, paramToggles, providerProblem, togglesOff } from '@shared/providers'
import { useOAuth } from '../../store/oauthStore'
import { alertDialog, useUi } from '../../store/uiStore'
import FileChip from './FileChip'
import ModelSelect from './ModelSelect'
import ParamsPanel from './ParamsPanel'
import ThinkingSelect from './ThinkingSelect'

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
  const [files, setFiles] = useState<PendingFile[]>(() => draftFiles.get(sessionId) ?? [])
  const [panelOpen, setPanelOpen] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  // 放不下时：1 级去掉发送键的文字，2 级其他按钮也只留图标（模型名过长时省略），3 级左侧的按钮换行
  const logins = useOAuth((s) => s.logins)
  useFitRow(barRef, 3, [params, settings, busy, logins])

  const provider = settings.providers[params.providerId]
  /** 用 OAuth 登录使用的厂商 */
  const oauth = OAUTH_PROVIDERS[params.providerId]
  const promptName = settings.systemPrompts.find((p) => p.id === params.systemPromptId)?.name ?? '无系统提示词'
  /** 不能发送的原因 */
  const problem = !provider ? '这个会话使用的厂商已被删除，请重新选择模型。' : providerProblem(provider, logins)
  const customCount = countCustomParams(params)

  useEffect(() => {
    drafts.set(sessionId, text)
  }, [sessionId, text])

  useEffect(() => {
    if (files.length) draftFiles.set(sessionId, files)
    else draftFiles.delete(sessionId)
  }, [sessionId, files])

  /** 当前模型不支持的文件的说明 */
  const rules = provider ? fileRules(provider) : ''
  const supportedText = SUPPORTED_TEXT[rules as keyof typeof SUPPORTED_TEXT]
  const warnOf = (f: PendingFile): string | undefined =>
    !provider || fileSupported(rules, f)
      ? undefined
      : `当前模型（${provider.name}）不支持此类文件${supportedText ? `；支持：${supportedText}` : ''}`

  /** 把选好或拖入的文件加到发送框（同一文件不重复添加） */
  const addPicked = async (picked: { files: PendingFile[]; errors: string[] }): Promise<void> => {
    if (picked.files.length) {
      setFiles((prev) => [...prev, ...picked.files.filter((p) => !prev.some((x) => x.path === p.path))])
    }
    if (picked.errors.length) await alertDialog('以下文件无法添加', picked.errors.join('\n'))
    taRef.current?.focus()
  }

  const addFiles = async (): Promise<void> => {
    pinTab(sessionId)
    // 打开时显示上次选择文件的文件夹
    const picked = await window.api.pickFiles(useApp.getState().settings.ui.fileDialogDir || undefined)
    if (picked.dir) setFileDialogDir(picked.dir)
    await addPicked(picked)
  }

  /** 从程序外拖入文件：拖到会话区上方时显示提示框，松开后加到发送框 */
  const [dropRect, setDropRect] = useState<DOMRect | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const addPickedRef = useRef(addPicked)
  addPickedRef.current = addPicked
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    /** 鼠标在会话区（会话名条以下，含发送框）上且没有打开设置、回收站、对话框时，返回会话区的位置 */
    const zone = (e: DragEvent): DOMRect | null => {
      const ui = useUi.getState()
      if (ui.settingsOpen || ui.trashOpen || ui.dialog) return null
      const r = rootRef.current?.closest('.chat')?.querySelector('.chat-scroll')?.getBoundingClientRect()
      if (!r) return null
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
      return inside ? r : null
    }
    // 在 document 的捕获阶段处理：先于目录树等处的拖放处理，晚于 App 中拒绝拖放的默认处理
    const onOver = (e: DragEvent): void => {
      if (!e.dataTransfer?.types.includes('Files')) return
      const r = zone(e)
      e.preventDefault()
      e.dataTransfer.dropEffect = r ? 'copy' : 'none'
      setDropRect(r)
      // 拖出窗口或取消拖动后不再收到 dragover：隐藏提示框
      clearTimeout(timer)
      timer = setTimeout(() => setDropRect(null), 200)
    }
    const onDrop = (e: DragEvent): void => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      clearTimeout(timer)
      setDropRect(null)
      if (!zone(e)) return
      const paths = [...e.dataTransfer.files].map((f) => window.api.pathForFile(f)).filter(Boolean)
      if (!paths.length) return
      pinTab(sessionId)
      void window.api
        .addDroppedFiles(paths)
        .then((r) => addPickedRef.current(r))
        .catch((err) => alertDialog('无法添加文件', (err as Error).message))
    }
    document.addEventListener('dragover', onOver, true)
    document.addEventListener('drop', onDrop, true)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('dragover', onOver, true)
      document.removeEventListener('drop', onDrop, true)
    }
  }, [sessionId])

  useEffect(() => {
    // 从目录树单击打开时焦点留在目录树，这样可以直接按 Del 删除
    if (!document.activeElement?.closest('.tree')) taRef.current?.focus()
  }, [sessionId])

  /** 刚从对话中放入文字：显示后把光标移到末尾 */
  const appended = useRef(false)
  useEffect(
    () =>
      onAppendDraft(sessionId, (add) => {
        pinTab(sessionId)
        appended.current = true
        setText((old) => joinDraft(old, add))
      }),
    [sessionId]
  )

  useLayoutEffect(() => {
    const ta = taRef.current
    if (!ta) return
    fitHeight(ta)
    if (!appended.current) return
    appended.current = false
    ta.focus()
    ta.setSelectionRange(ta.value.length, ta.value.length)
    ta.scrollTop = ta.scrollHeight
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

  const canSend = !!text.trim() || files.length > 0

  const send = async (): Promise<void> => {
    if (busy || !canSend) return
    const bad = files.filter((f) => !fileSupported(rules, f))
    if (provider && bad.length) {
      await alertDialog(
        '当前模型不支持这些文件',
        `${bad.map((f) => `「${f.name}」`).join('、')}\n\n${provider.name} 支持：${supportedText ?? '文本文件'}。请移除这些文件，或换用其他模型。`
      )
      return
    }
    const sentText = text
    const sentFiles = files
    setText('')
    setFiles([])
    drafts.delete(sessionId)
    // 文件复制失败或取消重传过期文件时恢复输入框中的内容
    if (!(await sendMessage(sessionId, sentText, sentFiles))) {
      drafts.set(sessionId, sentText)
      if (sentFiles.length) draftFiles.set(sessionId, sentFiles)
      setText(sentText)
      setFiles(sentFiles)
    }
  }

  return (
    <div className="composer" ref={rootRef}>
      {/* 放在页面最外层：不受发送框的层级和鼠标设置影响，也不挡住拖放的目标 */}
      {dropRect &&
        createPortal(
          <div
            className="file-drop-overlay"
            style={{ left: dropRect.left, top: dropRect.top, width: dropRect.width, height: dropRect.height }}
          >
            <div className="file-drop-hint">
              <Paperclip size="1.6rem" />
            </div>
          </div>,
          document.body
        )}
      {problem && (
        <div className="composer-warn">
          <AlertTriangle size="1em" />
          <span>{problem}</span>
          {provider && (
            <button
              className="link-btn"
              onClick={() => {
                if (!oauth) useUi.setState({ settingsProvider: params.providerId })
                openSettings(oauth ? 'oauth' : 'provider')
              }}
            >
              前往设置
            </button>
          )}
        </div>
      )}
      <div className="composer-box">
        {files.length > 0 && (
          <div className="file-list composer-files">
            {files.map((f) => (
              <FileChip
                key={f.path}
                name={f.name}
                size={f.size}
                kind={f.kind}
                warn={warnOf(f)}
                onRemove={() => setFiles((prev) => prev.filter((x) => x.path !== f.path))}
                onOpen={() =>
                  void window.api
                    .openPickedFile(f.path)
                    .catch(() => alertDialog('无法打开文件', `「${f.name}」已被移动、删除或无法打开。`))
                }
              />
            ))}
          </div>
        )}
        <textarea
          ref={taRef}
          className="composer-input"
          placeholder={`输入消息，${MOD_KEY}+Enter 发送，Enter 换行`}
          value={text}
          rows={1}
          onChange={(e) => setText(e.target.value)}
          // 手动点进输入框或在其中打字：预览中的会话转为固定的标签页（打开时自动获得焦点不算）
          onMouseDown={() => pinTab(sessionId)}
          onKeyDown={(e) => {
            pinTab(sessionId)
            if (e.key === 'Enter' && isModKey(e) && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="composer-bar" ref={barRef}>
          <div className="composer-tools">
            <button className="chip-btn icon-only" title="添加文件" onClick={() => void addFiles()}>
              <Paperclip size="1em" />
            </button>

            <ModelSelect settings={settings} params={params} onChange={(patch) => updateParams(sessionId, patch)} />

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
                <button>
                  <span className="chip-label">{promptName}</span>
                </button>
                <div className="picker-scroll">
                  <option value="">无系统提示词</option>
                  {settings.systemPrompts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  <hr />
                  <option value="__manage__" className="option-action">
                    管理系统提示词…
                  </option>
                </div>
              </select>
            </div>

            {provider && <ThinkingSelect params={params} onChange={(patch) => updateParams(sessionId, patch)} />}

            {/* 自定义厂商没有可设置的开关 */}
            <div className="params-anchor" ref={panelRef} hidden={!paramToggles(params).length}>
              <button
                className={`chip-btn${panelOpen ? ' active' : ''}`}
                onClick={() => setPanelOpen((v) => !v)}
                title="模型设置"
              >
                <SlidersHorizontal size="0.95em" />
                <span>参数{customCount > 0 ? ` · ${customCount}` : ''}</span>
              </button>
              {panelOpen && (
                <div className="popover params-popover">
                  <div className="popover-head">
                    <span>模型设置</span>
                    <button className="link-btn" onClick={() => updateParams(sessionId, togglesOff())}>
                      恢复默认
                    </button>
                  </div>
                  <ParamsPanel params={params} onChange={(patch) => updateParams(sessionId, patch)} />
                </div>
              )}
            </div>

            {/* 提示使用的是套餐的用量，与使用 API 的同名模型区分开 */}
            {oauth && !problem && (
              <button
                className="chip-btn"
                title="正在使用 ChatGPT 套餐，点击管理用量"
                onClick={() => void window.api.openExternal(oauth.usageUrl)}
              >
                <Gauge size="0.95em" />
                <span>ChatGPT 套餐</span>
              </button>
            )}
          </div>
          {busy ? (
            <button className="send-btn stop" title="停止生成" onClick={() => stopGeneration(sessionId)}>
              <Square size="0.8em" fill="currentColor" />
              <span>停止</span>
            </button>
          ) : (
            <button
              className="send-btn"
              title={`发送 (${MOD_KEY}+Enter)`}
              disabled={!canSend}
              onClick={() => void send()}
            >
              <span>{MOD_KEY}+Enter</span>
              <ArrowUp size="1.1em" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
