import { useState } from 'react'
import { Plus, Star, Trash2 } from 'lucide-react'
import type { SystemPrompt } from '@shared/types'
import { newId, updateSettings, useApp } from '../../store/appStore'
import { confirmDialog } from '../../store/uiStore'

export default function PromptSettings(): React.JSX.Element {
  const prompts = useApp((s) => s.settings.systemPrompts)
  const defaultId = useApp((s) => s.settings.defaultPromptId)
  const [selected, setSelected] = useState<string | null>(prompts[0]?.id ?? null)
  const current = prompts.find((p) => p.id === selected) ?? null

  const update = (id: string, patch: Partial<SystemPrompt>): void =>
    updateSettings((s) => ({ ...s, systemPrompts: s.systemPrompts.map((p) => (p.id === id ? { ...p, ...patch } : p)) }))

  const add = (): void => {
    const p: SystemPrompt = { id: newId(), name: `提示词 ${prompts.length + 1}`, content: '' }
    updateSettings((s) => ({ ...s, systemPrompts: [...s.systemPrompts, p] }))
    setSelected(p.id)
  }

  const remove = async (p: SystemPrompt): Promise<void> => {
    if (!(await confirmDialog('删除系统提示词', `确定删除「${p.name}」吗？`, { danger: true, okText: '删除' }))) return
    updateSettings((s) => ({
      ...s,
      systemPrompts: s.systemPrompts.filter((x) => x.id !== p.id),
      defaultPromptId: s.defaultPromptId === p.id ? null : s.defaultPromptId,
      lastParams: s.lastParams.systemPromptId === p.id ? { ...s.lastParams, systemPromptId: null } : s.lastParams
    }))
    setSelected(prompts.find((x) => x.id !== p.id)?.id ?? null)
  }

  const setDefault = (id: string | null): void =>
    updateSettings((s) => ({ ...s, defaultPromptId: id }))

  return (
    <div className="prompts">
      <div className="prompt-list">
        <button className="btn btn-block" onClick={add}>
          <Plus size="1em" /> 新建提示词
        </button>
        {prompts.map((p) => (
          <button
            key={p.id}
            className={`prompt-item${p.id === selected ? ' active' : ''}`}
            onClick={() => setSelected(p.id)}
          >
            <span className="prompt-name">{p.name || '(未命名)'}</span>
            {p.id === defaultId && <Star size="0.9em" className="prompt-star" fill="currentColor" />}
          </button>
        ))}
        {prompts.length === 0 && <div className="empty-hint">还没有系统提示词</div>}
      </div>
      <div className="prompt-editor">
        {current ? (
          <>
            <div className="field">
              <label>名称</label>
              <input className="input" value={current.name} onChange={(e) => update(current.id, { name: e.target.value })} />
            </div>
            <div className="field grow">
              <label>内容</label>
              <textarea
                className="input prompt-content"
                placeholder="例如：你是一位严谨的技术专家，回答要简洁准确。"
                value={current.content}
                onChange={(e) => update(current.id, { content: e.target.value })}
              />
            </div>
            <div className="row-actions">
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={defaultId === current.id}
                  onChange={(e) => setDefault(e.target.checked ? current.id : null)}
                />
                设为新会话的默认提示词
              </label>
              <span className="field-hint">未设置时沿用上一次关闭的会话</span>
              <div className="spacer" />
              <button className="btn btn-danger-ghost" onClick={() => void remove(current)}>
                <Trash2 size="1em" /> 删除
              </button>
            </div>
          </>
        ) : (
          <div className="empty-hint">新建一个系统提示词后，可以在聊天输入框上方选择使用。</div>
        )}
      </div>
    </div>
  )
}
