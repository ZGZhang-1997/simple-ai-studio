import { useEffect } from 'react'
import { RotateCcw } from 'lucide-react'
import { DEFAULT_TITLE_PROMPT } from '@shared/defaults'
import { updateSettings, useApp } from '../../store/appStore'
import ModelOptions, { modelKey, parseModelKey } from '../common/ModelOptions'
import PromptSettings from './PromptSettings'

/** 用大模型生成会话名：模型和系统提示词 */
function TitleGenSettings(): React.JSX.Element {
  const settings = useApp((s) => s.settings)
  const gen = settings.titleGen
  const set = (patch: Partial<typeof gen>): void =>
    updateSettings((s) => ({ ...s, titleGen: { ...s.titleGen, ...patch } }))
  // 提示词清空后，离开输入框或关闭设置时恢复为默认提示词
  const restoreEmptyPrompt = (): void => {
    if (!useApp.getState().settings.titleGen.prompt.trim()) set({ prompt: DEFAULT_TITLE_PROMPT })
  }
  useEffect(() => restoreEmptyPrompt, [])

  return (
    <div className="card">
      <div className="card-title">生成会话名功能</div>
      <div className="field">
        <label>所用模型（建议使用低成本模型）</label>
        <select
          className="select title-model"
          value={gen.providerId ? modelKey(gen.providerId, gen.model) : ''}
          onChange={(e) => set(e.target.value ? parseModelKey(e.target.value) : { providerId: '', model: '' })}
        >
          <option value="">与该会话使用的模型相同</option>
          <ModelOptions settings={settings} providerId={gen.providerId} model={gen.model} />
        </select>
      </div>
      <div className="field">
        <div className="field-label-row">
          <label>生成会话名所用系统提示词</label>
          {gen.prompt !== DEFAULT_TITLE_PROMPT && (
            <button className="mini-btn" onClick={() => set({ prompt: DEFAULT_TITLE_PROMPT })}>
              <RotateCcw size="0.9em" />
              <span>恢复默认</span>
            </button>
          )}
        </div>
        <textarea
          className="input title-prompt"
          value={gen.prompt}
          placeholder={DEFAULT_TITLE_PROMPT}
          onChange={(e) => set({ prompt: e.target.value })}
          onBlur={restoreEmptyPrompt}
        />
      </div>
    </div>
  )
}

export default function SessionSettings(): React.JSX.Element {
  return (
    <div className="form">
      <div className="card">
        <div className="card-title">系统提示词</div>
        <PromptSettings />
      </div>
      <TitleGenSettings />
    </div>
  )
}
