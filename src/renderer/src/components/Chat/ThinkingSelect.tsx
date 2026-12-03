import { Brain } from 'lucide-react'
import { effectiveThinkingLevel, thinkingSpec } from '@shared/providers'
import type { ChatParams, ThinkingLevel } from '@shared/types'

const LEVEL_NAMES: Record<ThinkingLevel, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh'
}

/** Gemini 的思考等级；其他厂商和不支持设置的模型不显示 */
export default function ThinkingSelect({
  params,
  onChange
}: {
  params: ChatParams
  onChange: (level: ThinkingLevel | null) => void
}): React.JSX.Element | null {
  const spec = params.providerId === 'gemini' ? thinkingSpec(params.model) : null
  if (!spec) return null
  return (
    <div className="chip-with-icon" title="思考等级">
      <Brain size="0.95em" />
      {/* 默认等级对应空值：选中它时不传参数 */}
      <select
        className="chip-select thinking-select"
        value={effectiveThinkingLevel(params) ?? ''}
        onChange={(e) => onChange((e.target.value || null) as ThinkingLevel | null)}
      >
        {!spec.default && <option value="">默认</option>}
        {spec.levels.map((l) => (
          <option key={l} value={l === spec.default ? '' : l}>
            {LEVEL_NAMES[l] + (l === spec.default ? '（默认）' : '')}
          </option>
        ))}
      </select>
    </div>
  )
}
