import { deepseekWebTools, paramToggles } from '@shared/providers'
import type { ChatParams } from '@shared/types'

interface PanelProps {
  params: ChatParams
  onChange: (patch: Partial<ChatParams>) => void
}

/** 模型设置面板（输入框下方「参数」弹出），按厂商显示；其余参数一律不传，使用模型默认值 */
export default function ParamsPanel({ params, onChange }: PanelProps): React.JSX.Element {
  return (
    <div className="params-panel">
      {paramToggles(params.providerId).map(({ key, label, hint }) => (
        <label key={key} className="param-row check-row">
          <div className="param-label">
            <span>{label}</span>
            <span className="param-hint">{hint}</span>
          </div>
          <input
            type="checkbox"
            className="switch"
            checked={params[key]}
            onChange={(e) => onChange({ [key]: e.target.checked })}
          />
        </label>
      ))}
      {params.providerId === 'deepseek' && !deepseekWebTools(params.model) && (
        <div className="param-note">官方文档只说明 deepseek-flash 支持这两项，用于当前模型可能报错或不生效。</div>
      )}
    </div>
  )
}
