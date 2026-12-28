import { Brain } from 'lucide-react'
import { effectiveThinkingLevel, thinkingKey, thinkingSpec } from '@shared/providers'
import type { ChatParams, ThinkingLevel } from '@shared/types'

const LEVEL_NAMES: Record<ThinkingLevel, string> = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max'
}

/** 思考等级；不支持设置的模型不显示 */
export default function ThinkingSelect({
  params,
  onChange
}: {
  params: ChatParams
  onChange: (patch: Partial<ChatParams>) => void
}): React.JSX.Element | null {
  const spec = thinkingSpec(params.providerId, params.model)
  if (!spec) return null
  const level = effectiveThinkingLevel(params) ?? ''
  const nameOf = (l: ThinkingLevel): string => LEVEL_NAMES[l] + (l === spec.default ? '（默认）' : '')
  const current = spec.levels.find((l) => l === (level || spec.default))
  return (
    <div className="chip-with-icon" title="思考等级">
      <Brain size="0.95em" />
      {/* 默认等级对应空值：选中它时不传参数 */}
      <select
        className="chip-select thinking-select"
        value={level}
        onChange={(e) => onChange({ [thinkingKey(params.providerId)]: e.target.value || null })}
      >
        <button>
          <span className="chip-label">{current ? nameOf(current) : '默认'}</span>
        </button>
        <div className="picker-scroll">
          {!spec.default && <option value="">默认</option>}
          {spec.levels.map((l) => (
            <option key={l} value={l === spec.default ? '' : l}>
              {nameOf(l)}
            </option>
          ))}
        </div>
      </select>
    </div>
  )
}
