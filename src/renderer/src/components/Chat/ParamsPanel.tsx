import { deepseekWebTools, effectiveThinkingLevel, thinkingSpec } from '@shared/providers'
import type { ChatParams, ThinkingLevel } from '@shared/types'

interface PanelProps {
  params: ChatParams
  onChange: (patch: Partial<ChatParams>) => void
}

const LEVEL_NAMES: Record<ThinkingLevel, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh'
}

function Check({
  label,
  hint,
  checked,
  onChange
}: {
  label: string
  hint: string
  checked: boolean
  onChange: (v: boolean) => void
}): React.JSX.Element {
  return (
    <label className="param-row check-row">
      <div className="param-label">
        <span>{label}</span>
        <span className="param-hint">{hint}</span>
      </div>
      <input type="checkbox" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

function ThinkingRow({ params, onChange }: PanelProps): React.JSX.Element {
  const spec = thinkingSpec(params.model)
  return (
    <div className="param-row">
      <div className="param-label">
        <span>思考等级</span>
        <span className="param-hint">{spec ? '选默认等级时不传此参数' : '该模型不支持设置思考等级'}</span>
      </div>
      <div className="param-control">
        {/* 默认等级对应空值：选中它时不传参数 */}
        <select
          className="select"
          value={effectiveThinkingLevel(params) ?? ''}
          disabled={!spec}
          onChange={(e) => onChange({ thinkingLevel: (e.target.value || null) as ThinkingLevel | null })}
        >
          {!spec?.default && <option value="">默认</option>}
          {spec?.levels.map((l) => (
            <option key={l} value={l === spec.default ? '' : l}>
              {LEVEL_NAMES[l] + (l === spec.default ? '（默认）' : '')}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

/** 模型设置面板（输入框下方「参数」弹出），按厂商显示；其余参数一律不传，使用模型默认值 */
export default function ParamsPanel({ params, onChange }: PanelProps): React.JSX.Element {
  if (params.providerId === 'deepseek') {
    return (
      <div className="params-panel">
        <Check
          label="联网搜索"
          hint="deepseek_web_search：联网搜索并给出来源"
          checked={params.webSearch}
          onChange={(v) => onChange({ webSearch: v })}
        />
        <Check
          label="读链接"
          hint="deepseek_read_url：读取提问中的网页链接"
          checked={params.readUrl}
          onChange={(v) => onChange({ readUrl: v })}
        />
        {!deepseekWebTools(params.model) && (
          <div className="param-note">官方文档只说明 deepseek-flash 支持这两项，用于当前模型可能报错或不生效。</div>
        )}
      </div>
    )
  }
  return (
    <div className="params-panel">
      <Check
        label="代码执行"
        hint="code_execution：编写并运行 Python 代码"
        checked={params.codeExecution}
        onChange={(v) => onChange({ codeExecution: v })}
      />
      <Check
        label="Google 搜索"
        hint="google_search：联网搜索并给出来源"
        checked={params.googleSearch}
        onChange={(v) => onChange({ googleSearch: v })}
      />
      <Check
        label="URL 上下文"
        hint="url_context：读取提问中的网页链接"
        checked={params.urlContext}
        onChange={(v) => onChange({ urlContext: v })}
      />
      <ThinkingRow params={params} onChange={onChange} />
    </div>
  )
}
