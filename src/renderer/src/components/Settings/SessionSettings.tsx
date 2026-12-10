import { useEffect } from 'react'
import { Info, RotateCcw } from 'lucide-react'
import { DEFAULT_PLANTUML_SERVER, DEFAULT_TITLE_PROMPT } from '@shared/defaults'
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
        <label>模型</label>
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

/** 回复中的图表渲染 */
function DiagramSettings(): React.JSX.Element {
  const diagrams = useApp((s) => s.settings.diagrams)
  const setDiagrams = (patch: Partial<typeof diagrams>): void =>
    updateSettings((s) => ({ ...s, diagrams: { ...s.diagrams, ...patch } }))
  return (
    <div className="card">
      <div className="card-title">
        图表渲染
        <span
          className="info-tip"
          title={
            '回复中的 Mermaid、Graphviz、D2、SVG、HTML、Vega-Lite、TikZ、PGFPlots、Typst 代码默认显示渲染结果，在本机渲染。' +
            'Asymptote 需要本机安装 Asymptote。'
          }
        >
          <Info size="0.95em" />
        </span>
      </div>
      <label className="param-row check-row">
        <div className="param-label">
          <span>PlantUML 在线渲染</span>
          <span className="param-hint">
            PlantUML 无法在程序内离线渲染。开启后会把 PlantUML 代码发送到下面的服务器生成图片。
          </span>
        </div>
        <input
          type="checkbox"
          className="switch"
          checked={diagrams.plantumlOnline}
          onChange={(e) => setDiagrams({ plantumlOnline: e.target.checked })}
        />
      </label>
      {diagrams.plantumlOnline && (
        <div className="field">
          <label>PlantUML 服务器</label>
          <input
            className="input"
            placeholder={DEFAULT_PLANTUML_SERVER}
            value={diagrams.plantumlServer}
            onChange={(e) => setDiagrams({ plantumlServer: e.target.value })}
            onBlur={() => !diagrams.plantumlServer.trim() && setDiagrams({ plantumlServer: DEFAULT_PLANTUML_SERVER })}
            spellCheck={false}
          />
          <div className="field-hint">默认是 PlantUML 官方服务器，也可以填写自己部署的 PlantUML Server。</div>
        </div>
      )}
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
      <DiagramSettings />
    </div>
  )
}
