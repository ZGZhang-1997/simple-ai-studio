import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { PROTOCOLS } from '@shared/providers'
import type { Protocol } from '@shared/types'
import { useDismiss } from '../../lib/useDismiss'

export interface CustomProvider {
  name: string
  protocol: Protocol
}

/** 自定义api接入：填写名称、选择协议格式。initial 为正在编辑的厂商；taken 为其他厂商的名称 */
export default function CustomProviderDialog({
  initial,
  taken,
  onClose,
  onSubmit
}: {
  initial?: CustomProvider
  taken: string[]
  onClose: () => void
  onSubmit: (value: CustomProvider) => void
}): React.JSX.Element {
  const [name, setName] = useState(initial?.name ?? '')
  const [protocol, setProtocol] = useState<Protocol>(initial?.protocol ?? 'chat')
  const id = useId()
  useDismiss(true, onClose)

  const trimmed = name.trim()
  const duplicate = taken.some((t) => t.toLowerCase() === trimmed.toLowerCase())
  const canSubmit = !!trimmed && !duplicate

  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="dialog"
        onSubmit={(e) => {
          e.preventDefault()
          if (canSubmit) onSubmit({ name: trimmed, protocol })
        }}
      >
        <div className="dialog-title">{initial ? '编辑自定义api' : '自定义api接入'}</div>
        <div className="field">
          <label htmlFor={`${id}-name`}>名称</label>
          <input
            id={`${id}-name`}
            className="input"
            placeholder="显示在厂商下拉框中的名称"
            value={name}
            maxLength={40}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            spellCheck={false}
          />
          {duplicate && <div className="field-hint error">已有同名的厂商</div>}
        </div>
        <div className="field">
          <label htmlFor={`${id}-protocol`}>协议格式</label>
          <select
            id={`${id}-protocol`}
            className="select"
            value={protocol}
            onChange={(e) => setProtocol(e.target.value as Protocol)}
          >
            {Object.entries(PROTOCOLS).map(([key, p]) => (
              <option key={key} value={key}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="field-hint">请求路径为 {PROTOCOLS[protocol].path}</div>
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" disabled={!canSubmit}>
            确定
          </button>
        </div>
      </form>
    </div>,
    document.body
  )
}
