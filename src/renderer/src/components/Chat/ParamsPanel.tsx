import { RotateCcw } from 'lucide-react'
import type { ChatParams, ThinkingLevel } from '@shared/types'

type NumKey =
  | 'temperature'
  | 'topP'
  | 'topK'
  | 'maxOutputTokens'
  | 'presencePenalty'
  | 'frequencyPenalty'
  | 'seed'
  | 'thinkingBudget'

interface NumSpec {
  key: NumKey
  label: string
  hint: string
  min?: number
  max?: number
  step: number
  slider?: { min: number; max: number; fallback: number }
  integer?: boolean
}

const NUM_SPECS: NumSpec[] = [
  { key: 'temperature', label: 'Temperature', hint: '随机性，越高越发散（0 ~ 2）', min: 0, max: 2, step: 0.05, slider: { min: 0, max: 2, fallback: 1 } },
  { key: 'topP', label: 'Top P', hint: '核采样概率阈值（0 ~ 1）', min: 0, max: 1, step: 0.01, slider: { min: 0, max: 1, fallback: 0.95 } },
  { key: 'topK', label: 'Top K', hint: '每步候选 token 数量', min: 1, step: 1, integer: true },
  { key: 'maxOutputTokens', label: '最大输出 Tokens', hint: '回复长度上限', min: 1, step: 1, integer: true },
  { key: 'thinkingBudget', label: '思考预算', hint: 'Gemini 2.5：-1 动态，0 关闭思考，其他为 token 数', min: -1, step: 1, integer: true },
  { key: 'presencePenalty', label: 'Presence Penalty', hint: '出现惩罚（-2 ~ 2）', min: -2, max: 2, step: 0.1 },
  { key: 'frequencyPenalty', label: 'Frequency Penalty', hint: '频率惩罚（-2 ~ 2）', min: -2, max: 2, step: 0.1 },
  { key: 'seed', label: 'Seed', hint: '随机种子，固定后输出更可复现', step: 1, integer: true }
]

const LEVELS: { v: ThinkingLevel | ''; label: string }[] = [
  { v: '', label: '默认' },
  { v: 'minimal', label: 'Minimal' },
  { v: 'low', label: 'Low' },
  { v: 'medium', label: 'Medium' },
  { v: 'high', label: 'High' }
]

function NumRow({
  spec,
  value,
  onChange
}: {
  spec: NumSpec
  value: number | null
  onChange: (v: number | null) => void
}): React.JSX.Element {
  const clamp = (n: number): number => {
    let v = spec.integer ? Math.round(n) : n
    if (spec.min !== undefined) v = Math.max(spec.min, v)
    if (spec.max !== undefined) v = Math.min(spec.max, v)
    return v
  }
  return (
    <div className="param-row">
      <div className="param-label" title={spec.hint}>
        <span>{spec.label}</span>
        <span className="param-hint">{spec.hint}</span>
      </div>
      <div className="param-control">
        {spec.slider && (
          <input
            type="range"
            className={`slider${value === null ? ' unset' : ''}`}
            min={spec.slider.min}
            max={spec.slider.max}
            step={spec.step}
            value={value ?? spec.slider.fallback}
            onChange={(e) => onChange(clamp(Number(e.target.value)))}
          />
        )}
        <input
          type="number"
          className="input num-input"
          placeholder="默认"
          step={spec.step}
          min={spec.min}
          max={spec.max}
          value={value ?? ''}
          onChange={(e) => {
            const raw = e.target.value
            if (raw === '') onChange(null)
            else if (!Number.isNaN(Number(raw))) onChange(clamp(Number(raw)))
          }}
        />
        <button
          className="icon-btn"
          title="恢复默认（不传此参数）"
          disabled={value === null}
          onClick={() => onChange(null)}
        >
          <RotateCcw size="0.9em" />
        </button>
      </div>
    </div>
  )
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

/** 模型调用参数编辑面板（输入框上方弹出面板与设置中的默认参数共用） */
export default function ParamsPanel({
  params,
  onChange
}: {
  params: ChatParams
  onChange: (patch: Partial<ChatParams>) => void
}): React.JSX.Element {
  return (
    <div className="params-panel">
      {NUM_SPECS.map((spec) => (
        <NumRow key={spec.key} spec={spec} value={params[spec.key]} onChange={(v) => onChange({ [spec.key]: v })} />
      ))}
      <div className="param-row">
        <div className="param-label">
          <span>思考等级</span>
          <span className="param-hint">Gemini 3：设置后优先于思考预算</span>
        </div>
        <div className="param-control">
          <select
            className="select"
            value={params.thinkingLevel ?? ''}
            onChange={(e) => onChange({ thinkingLevel: (e.target.value || null) as ThinkingLevel | null })}
          >
            {LEVELS.map((l) => (
              <option key={l.v} value={l.v}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Check
        label="显示思考过程"
        hint="includeThoughts：返回模型的思考摘要"
        checked={params.includeThoughts}
        onChange={(v) => onChange({ includeThoughts: v })}
      />
      <Check
        label="Google 搜索"
        hint="googleSearch 工具：联网搜索并给出来源"
        checked={params.googleSearch}
        onChange={(v) => onChange({ googleSearch: v })}
      />
      <Check
        label="URL 上下文"
        hint="urlContext 工具：读取提问中的网页链接"
        checked={params.urlContext}
        onChange={(v) => onChange({ urlContext: v })}
      />
      <div className="param-row column">
        <div className="param-label">
          <span>停止序列</span>
          <span className="param-hint">每行一个，生成遇到时停止（最多 5 个）</span>
        </div>
        <textarea
          className="input"
          rows={2}
          value={params.stopSequences.join('\n')}
          onChange={(e) => onChange({ stopSequences: e.target.value.split('\n').slice(0, 5) })}
        />
      </div>
    </div>
  )
}
